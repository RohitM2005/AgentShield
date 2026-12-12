package com.agentshield.controlledfiles;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(ControlledFileProperties.class)
public class ControlledFileConfiguration {
}
