# Slice House

A white-and-red pizza shop demo built with React, TypeScript, Motion, and Three.js.

![Slice House homepage with a pepperoni slice lifting from the pizza and stretching melted cheese](docs/media/slice-house-homepage.webp)

## Build your own pizza

Pick toppings to watch them land on a baked, tomato-sauced crust. Ingredients scatter in their own patterns, and mozzarella and cheddar melt across the base. The preview and price update as you add or remove toppings.

![Animated pizza builder adding melted mozzarella, pepperoni, black olives, and basil](docs/media/custom-pizza-builder.gif)

## Run locally

```powershell
npm install
npm run dev
```

Use the local URL printed by Vite. Run `npm run build` to generate the static output in `dist/`.

The cart persists locally. Checkout uses sample rupee prices and a 5% demo tax, with a sample or manually entered delivery address. Delivery supports offline payment and optional Razorpay Test Mode.
## Run the Spring Boot account service

Use Java 17 and Maven. In one terminal, run the API from the repository root.

```powershell
cd backend
mvn spring-boot:run "-Dspring-boot.run.profiles=local"
```

In a second terminal, run `npm run dev` from the repository root and open the Vite URL. Vite proxies `/api` to the Spring Boot service on `127.0.0.1:8091`. Use a local SMTP inbox such as [Mailpit](https://mailpit.axllent.org/) on port 1025. Open its web inbox at `http://127.0.0.1:8025` to read the registration code. Local account records are stored in the ignored `backend/data/` directory.

Try registering from the profile icon or from checkout. Registration verifies an email code before activating the account, and checkout asks for sign-in after displaying the total. The delivery form and order confirmation are still a demo.

The API uses Spring Security, Argon2id password hashes, CSRF protection and server-side sessions. The local profile permits HTTP on loopback. For a hosted environment, use HTTPS, serve or proxy the API under the same origin as the frontend, and configure your SMTP provider and sender using environment variables. The in-memory sessions and rate limits are scoped to one service instance.

Customer sessions expire after 30 minutes of inactivity or eight hours after sign-in. Checkout uses a browser key created at sign-in and stored in IndexedDB. A single-use proof expires after two minutes and covers one checkout payload and idempotency key. Production requires HTTPS for browser crypto. Customers who clear site data need to sign in again. Set `SLICEHOUSE_PUBLIC_ORIGIN` to the storefront origin to enable the browser Origin check.

On Render, set the web service's **Health Check Path** to `/health`. It returns HTTP 200 and `{"status":"up"}` when the application can respond. Render's built-in health checks monitor running instances. For one-minute uptime monitoring, point an external HTTP monitor at the backend's public `/health` URL. Regular inbound requests can keep a Free instance awake and consume the workspace's Free instance hours. See [Render's idle spin-down rules](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts).

## Investigate storefront and backend errors

In Render, open the Slice House web service and select **Logs** for runtime output. The backend writes structured JSON to standard output. Each event has a timestamp, severity, service name and source. Search for an `event`, `requestId`, or `traceId`, and set the time range to when the issue occurred. `traceId` is the storefront support reference shown on checkout and page errors. It correlates activity from that page with API requests. [Render runtime logs](https://render.com/docs/logging)

Use `browser_action` to inspect actions such as `CART_ADD`, `CHECKOUT_OPEN` and `PAYMENT_FAILED`. Use `api_request` to inspect the server route, HTTP status and latency, and `api_exception` for exceptions that reached the request filter. The route uses placeholders in place of order IDs and other parameters. Email submission and retry events report the result of the SMTP attempt. The email provider dashboard shows delivery to the recipient's mail server.

Browser events omit typed values, payment details, credentials, and free-text error messages. They can be lost while the browser is offline and are intended for diagnostics. Keep the order and payment records as the source for financial reconciliation. For the extra detail on routine requests or ineligible password resets, set `LOGGING_LEVEL_COM_SLICEHOUSE=DEBUG` on the backend while investigating.

## Ordering interruptions and maintenance

The storefront checks `/api/service-status` when it loads or encounters a connection failure. Customers can check again and keep browsing the loaded menu. Existing Razorpay orders can be checked during maintenance. When Razorpay reports no captured or active attempt, an interrupted order can resume with its original Razorpay order ID.

Set `SLICEHOUSE_MAINTENANCE_ENABLED=true` to pause new checkouts. For advance notice, also set `SLICEHOUSE_MAINTENANCE_STARTS_AT` to an ISO 8601 UTC timestamp such as `2026-12-20T17:00:00Z`. `SLICEHOUSE_MAINTENANCE_RESUMES_AT` is an optional estimate shown to customers. Set `SLICEHOUSE_MAINTENANCE_ENABLED=false` to reopen ordering when work is complete. The `/health` liveness endpoint stays available during maintenance.

Publish the `status` directory as a separate static site to make the branded fallback reachable when the main web service is down. Its **Try Slice House again** link points to the storefront. For automatic fallback at the storefront URL during unexpected outages, configure a separately hosted proxy to serve the status page when the HTML origin is unreachable. Render's custom maintenance page URL is available for planned maintenance on paid web services. [Render maintenance mode](https://render.com/docs/maintenance-mode)

## Use PostgreSQL locally

If PostgreSQL is running locally, connect as its administrator and create a dedicated database and login. In PowerShell, open `psql` using your installed version’s `bin` directory.

```powershell
& 'C:/Program Files/PostgreSQL/18/bin/psql.exe' -h 127.0.0.1 -p 5432 -U postgres -d postgres
```

At the `psql` prompt, run the following. Enter a new password for `slicehouse_app` when prompted.

```sql
CREATE ROLE slicehouse_app LOGIN;
\password slicehouse_app
CREATE DATABASE slicehouse OWNER slicehouse_app;
\q
```

Stop any running Slice House backend. From the repository root, start Spring Boot with both profiles. Use the `slicehouse_app` password at the credential prompt.

```powershell
$env:SLICEHOUSE_DB_PASSWORD = (Get-Credential -UserName slicehouse_app -Message 'Enter your database password').GetNetworkCredential().Password
cd backend
mvn spring-boot:run "-Dspring-boot.run.profiles=local,postgres"
```

Spring Boot creates `customer_account` on startup. The `postgres` profile defaults to `jdbc:postgresql://127.0.0.1:5432/slicehouse` and the `slicehouse_app` login. Override them with `SLICEHOUSE_DB_URL` and `SLICEHOUSE_DB_USER` if needed. The existing H2 accounts stay in the local file. A new PostgreSQL database starts with an empty account table.

## Orders and confirmation email

With the account service running, sign in, add pizzas, and place an order. Checkout shows the saved order number and the backend’s totals. Open your profile and select **Order history** to view receipts.

## Razorpay checkout

Set `SLICEHOUSE_RAZORPAY_KEY_ID` to the Razorpay Test Mode Key ID that starts with `rzp_test_` and `SLICEHOUSE_RAZORPAY_KEY_SECRET` to the matching Key Secret. On Render, use the backend service's **Environment** page. For local PowerShell testing, set them in the backend terminal before starting Spring Boot.

```powershell
$env:SLICEHOUSE_RAZORPAY_KEY_ID = Read-Host 'Razorpay Test Mode Key ID'
$env:SLICEHOUSE_RAZORPAY_KEY_SECRET = [Net.NetworkCredential]::new('', (Read-Host 'Razorpay Key Secret' -AsSecureString)).Password
```

In delivery checkout, select **Pay online with Razorpay (test)**. For a simulated UPI payment, use `success@razorpay` or `failure@razorpay` when the test checkout offers UPI ID entry. [Razorpay test instructions](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps#2-test-integration)

For webhook delivery, open **Account & Settings → Webhooks** in Razorpay Test Mode. Add the backend's public HTTPS URL ending in `/api/payments/razorpay/webhook` and select `payment.captured`. Configure the same separate webhook secret in Razorpay and the backend's `SLICEHOUSE_RAZORPAY_WEBHOOK_SECRET` environment variable. Local checkout can verify a payment through the browser callback without a public webhook. Use a deployed HTTPS endpoint to test webhook delivery. [Razorpay webhook configuration](https://razorpay.com/docs/webhooks/setup-edit-payments)

Spring Boot saves the priced order before opening Razorpay. A pending online order stays out of confirmed history and the receipt queue. The backend checks the checkout or webhook signature and queries Razorpay for the payment. Capture must match the stored order ID, amount and INR currency. Payment IDs are unique and concurrent confirmations finalize the order once. **Check last online payment** in the same browser tab can recover an interrupted confirmation.

### Switching a deployment to Live Mode

One build supports both modes. The Key ID prefix selects the mode for new checkouts. A deployment uses one key pair at a time.

1. Deploy this build with the existing test credentials. Confirm a new test checkout and its capture webhook before changing keys.
2. In Razorpay **Live Mode**, create the `payment.captured` webhook for the deployed HTTPS URL ending in `/api/payments/razorpay/webhook`. Use a different webhook secret from the Test Mode webhook. Finish any pending test checkouts on this deployment before changing credentials.
3. In the backend service's Render **Environment** settings, replace `SLICEHOUSE_RAZORPAY_KEY_ID` with the `rzp_live_` Key ID, `SLICEHOUSE_RAZORPAY_KEY_SECRET` with its matching live secret, and `SLICEHOUSE_RAZORPAY_WEBHOOK_SECRET` with the live webhook secret. Apply the three values in the same deploy.
4. Verify a controlled live payment and its capture webhook, then confirm the order and receipt in Slice House. Keep the test credentials in local or staging environments. [Razorpay go-live checklist](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps#3-go-live-checklist)

Each order keeps the mode in which it started. Previously recorded Razorpay orders are labeled as test payments. To investigate an unfinished payment after swapping keys, use the original Razorpay mode in the dashboard.

Spring Boot prices orders from `shared/order-catalog.json`, which also supplies the storefront prices. Creating orders uses the existing session cookie and CSRF header. The backend associates orders with the signed-in account and uses an idempotency key to handle retries. The delivery address stays in the order record.

Confirmation email uses the SMTP settings already configured for registration. A pending email is stored with the order and retried on mail failure. The confirmation screen and order history are available once the database saves the order.

Run `mvn -f backend/pom.xml verify` to check the order API against an isolated test database.

## Enable Google sign-in

In Google Cloud, set up the OAuth consent screen and create a **Web application** OAuth client. Add `http://localhost:5173/api/auth/google/callback` as an authorized redirect URI. Use the same `localhost` origin when opening the React app. If Google asks you to add a test user, add the Google account you intend to test with. See the [Google OAuth web-server setup](https://developers.google.com/identity/protocols/oauth2/web-server).

In the backend PowerShell window, keep your existing database and mail variables, then enter your OAuth client credentials and run the additional `google` profile.

```powershell
$env:SLICEHOUSE_GOOGLE_CLIENT_ID = Read-Host 'Google OAuth client ID'
$env:SLICEHOUSE_GOOGLE_CLIENT_SECRET = (Get-Credential -UserName 'Google OAuth client' -Message 'Enter the OAuth client secret').GetNetworkCredential().Password
mvn spring-boot:run "-Dspring-boot.run.profiles=local,postgres,google"
```

Existing customers can sign in with their password, choose **Link Google** in their profile, and confirm their password before selecting a Google account. Linked accounts keep their existing Slice House order history. Google registration accepts a verified Gmail or Google Workspace email. Checkout resumes after Google returns the customer to Slice House.

For a hosted environment, register the deployed HTTPS callback with Google, set `SLICEHOUSE_GOOGLE_REDIRECT_URI` to that full URL, and route `/api` to Spring Boot on the same public origin as the frontend. Store the OAuth credentials as backend environment variables.

## Send production email with Resend

Signup verification, password resets and order confirmations share the backend SMTP settings. In Resend, verify a domain you control and create a sending API key. Use a From address on that verified domain.

Set these environment variables on the Render backend. Replace the example sender and key before deploying.

```dotenv
SPRING_MAIL_HOST=smtp.resend.com
SPRING_MAIL_PORT=2587
SPRING_MAIL_USERNAME=resend
SPRING_MAIL_PASSWORD=<Resend API key>
SPRING_MAIL_PROPERTIES_MAIL_SMTP_AUTH=true
SPRING_MAIL_PROPERTIES_MAIL_SMTP_STARTTLS_ENABLE=true
SPRING_MAIL_PROPERTIES_MAIL_SMTP_STARTTLS_REQUIRED=true
SPRING_MAIL_PROPERTIES_MAIL_SMTP_SSL_ENABLE=false
SPRING_MAIL_PROPERTIES_MAIL_SMTP_SSL_CHECKSERVERIDENTITY=true
SLICEHOUSE_MAIL_FROM=accounts@example.com
SLICEHOUSE_PUBLIC_ORIGIN=https://slicehouse-3sxd.onrender.com
```

Port 2587 uses STARTTLS and is outside the SMTP ports listed as blocked by Render Free. After deployment, request a fresh password reset for a password account and check **Resend → Emails** and the receiving inbox. [Resend SMTP settings](https://resend.com/docs/send-with-smtp) · [Render SMTP port rules](https://render.com/articles/can-i-send-email-over-smtp-from-render)


## Password recovery

Choose **Forgot password?** on the sign-in form and request a link using the email on the account. Spring Boot uses the SMTP settings already configured for registration. For Gmail, check the receiving inbox. With Mailpit, open the local inbox.

The single-use link expires in 20 minutes. After changing the password, sign in again with the new password. Existing sessions for the account are rejected on their next request. Accounts created only through Google can continue using **Continue with Google**.

The local profile sends links pointing to `http://localhost:5173`. On the hosted backend, set `SLICEHOUSE_PUBLIC_ORIGIN` to the storefront's public HTTPS origin so customers open the correct site.


## Enable authenticator-app verification

Set an encryption key on the Spring Boot backend before enabling the feature. Keep the same key across restarts and deployments. Losing it prevents the backend from reading the setup keys of existing authenticators. Use the deployment platform’s secret storage in production.

In your backend PowerShell window, these commands create a local key once, protect it with your Windows account, and load it into the environment for Spring Boot. Run the same block in a new terminal to reload the existing key.

```powershell
$mfaFolder = Join-Path $env:LOCALAPPDATA 'SliceHouse'
$mfaKeyFile = Join-Path $mfaFolder 'authenticator-key.dpapi'
if (!(Test-Path -LiteralPath $mfaKeyFile)) {
    New-Item -ItemType Directory -Force -Path $mfaFolder | Out-Null
    $keyBytes = New-Object byte[] 32
    $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $generator.GetBytes($keyBytes) } finally { $generator.Dispose() }
    $protectedKey = ConvertTo-SecureString ([Convert]::ToBase64String($keyBytes)) -AsPlainText -Force
    ConvertFrom-SecureString $protectedKey | Set-Content -LiteralPath $mfaKeyFile
}
$protectedKey = (Get-Content -LiteralPath $mfaKeyFile -Raw).Trim() | ConvertTo-SecureString
$env:SLICEHOUSE_MFA_ENCRYPTION_KEY = [Net.NetworkCredential]::new('', $protectedKey).Password
mvn spring-boot:run "-Dspring-boot.run.profiles=local,postgres,google"
```

After signing in, open **Profile → Set up authenticator**. Enter one code to finish setup, then save the recovery codes. Setup and turning off verification require a sign-in within the last five minutes.

An enrolled customer confirms sign-in with an authenticator code on browsers they have yet to remember. A successful challenge can remember the browser for 30 days. If the app has just used the current code, wait for the next one. A recovery code can substitute once. Once signed in, customers can place orders without another code.
