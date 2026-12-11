package com.agentshield.requests;
import java.util.UUID;
public class RequestNotFoundException extends RuntimeException { public RequestNotFoundException(UUID id) { super("Request not found: " + id); } }
