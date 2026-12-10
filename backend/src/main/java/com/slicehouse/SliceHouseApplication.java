package com.slicehouse;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@EnableScheduling
@SpringBootApplication
public class SliceHouseApplication {
    public static void main(String[] args) {
        SpringApplication.run(SliceHouseApplication.class, args);
    }
}
