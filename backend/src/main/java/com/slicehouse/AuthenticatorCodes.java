package com.slicehouse;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class AuthenticatorCodes {
    private static final String BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private final SecureRandom random = new SecureRandom();
    private final SecretKeySpec key;

    AuthenticatorCodes(@Value("${slicehouse.mfa.encryption-key:}") String configuredKey) {
        byte[] bytes = configuredKey.isBlank() ? null : Base64.getDecoder().decode(configuredKey);
        if (bytes != null && bytes.length != 32) throw new IllegalArgumentException("MFA key must contain 32 Base64-encoded bytes.");
        key = bytes == null ? null : new SecretKeySpec(bytes, "AES");
    }

    boolean available() { return key != null; }

    byte[] secret() {
        byte[] bytes = new byte[20];
        random.nextBytes(bytes);
        return bytes;
    }

    String browserToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    String recoveryCode() {
        byte[] bytes = new byte[12];
        random.nextBytes(bytes);
        return HexFormat.ofDelimiter("-").withUpperCase().formatHex(bytes).replaceAll("([A-F0-9]{2})-([A-F0-9]{2})", "$1$2");
    }

    static String base32(byte[] bytes) {
        var result = new StringBuilder();
        int bits = 0;
        int value = 0;
        for (byte next : bytes) {
            value = (value << 8) | (next & 255);
            bits += 8;
            while (bits >= 5) {
                bits -= 5;
                result.append(BASE32.charAt((value >> bits) & 31));
            }
        }
        if (bits > 0) result.append(BASE32.charAt((value << (5 - bits)) & 31));
        return result.toString();
    }

    String encrypt(long customer, byte[] secret) {
        if (!available()) throw TwoFactorService.unavailable();
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        byte[] encrypted = crypt(Cipher.ENCRYPT_MODE, customer, nonce, secret);
        return Base64.getEncoder().encodeToString(ByteBuffer.allocate(nonce.length + encrypted.length)
                .put(nonce).put(encrypted).array());
    }

    byte[] decrypt(long customer, String stored) {
        if (!available()) throw TwoFactorService.unavailable();
        byte[] bytes = Base64.getDecoder().decode(stored);
        return crypt(Cipher.DECRYPT_MODE, customer, Arrays.copyOfRange(bytes, 0, 12),
                Arrays.copyOfRange(bytes, 12, bytes.length));
    }

    private byte[] crypt(int mode, long customer, byte[] nonce, byte[] input) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, key, new GCMParameterSpec(128, nonce));
            cipher.updateAAD(ByteBuffer.allocate(Long.BYTES).putLong(customer).array());
            return cipher.doFinal(input);
        } catch (GeneralSecurityException exception) {
            throw TwoFactorService.unavailable();
        }
    }

    static String codeAt(byte[] secret, long counter) {
        try {
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(secret, "HmacSHA1"));
            byte[] digest = mac.doFinal(ByteBuffer.allocate(Long.BYTES).putLong(counter).array());
            int offset = digest[digest.length - 1] & 15;
            int value = ByteBuffer.wrap(digest, offset, Integer.BYTES).getInt() & Integer.MAX_VALUE;
            return String.format(Locale.ROOT, "%06d", value % 1_000_000);
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Authenticator code unavailable", exception);
        }
    }

    static long match(byte[] secret, String input, long counter, long last) {
        if (input == null || !input.matches("[0-9]{6}")) return -1;
        for (long candidate : new long[] {counter, counter - 1, counter + 1}) {
            if (candidate > last && MessageDigest.isEqual(codeAt(secret, candidate).getBytes(StandardCharsets.US_ASCII),
                    input.getBytes(StandardCharsets.US_ASCII))) return candidate;
        }
        return -1;
    }

    static String hash(String input) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(input.getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }
}
