package com.agentshield.common.error;

import com.agentshield.common.api.ApiError;
import com.agentshield.auth.InvalidCredentialsException;
import com.agentshield.agents.AgentNotFoundException;
import com.agentshield.requests.RequestNotFoundException;
import com.agentshield.requests.RequestAccessDeniedException;
import com.agentshield.requests.RequestExpiredException;
import com.agentshield.requests.RequestConflictException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.sql.SQLException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException exception) {
        return error(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request validation failed.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiError> handleUnreadableBody(HttpMessageNotReadableException exception) {
        return error(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body is malformed.");
    }

    @ExceptionHandler({IllegalArgumentException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<ApiError> handleInvalidArgument(Exception exception) {
        return error(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request parameters are invalid.");
    }

    @ExceptionHandler(AgentNotFoundException.class)
    public ResponseEntity<ApiError> handleAgentNotFound(AgentNotFoundException exception) {
        return error(HttpStatus.NOT_FOUND, "NOT_FOUND", "Requested agent was not found.");
    }

    @ExceptionHandler(RequestNotFoundException.class)
    public ResponseEntity<ApiError> handleRequestNotFound(RequestNotFoundException exception) {
        return error(HttpStatus.NOT_FOUND, "NOT_FOUND", "Requested item was not found.");
    }

    @ExceptionHandler(RequestAccessDeniedException.class)
    public ResponseEntity<ApiError> handleRequestAccessDenied(RequestAccessDeniedException exception) {
        return error(HttpStatus.FORBIDDEN, "FORBIDDEN", "You are not allowed to access this request.");
    }

    @ExceptionHandler(RequestConflictException.class)
    public ResponseEntity<ApiError> handleRequestConflict(RequestConflictException exception) {
        return error(HttpStatus.CONFLICT, "CONFLICT", "The request is no longer awaiting a decision.");
    }

    @ExceptionHandler(RequestExpiredException.class)
    public ResponseEntity<ApiError> handleRequestExpired(RequestExpiredException exception) {
        return error(HttpStatus.GONE, "EXPIRED", "The request approval window has expired.");
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ApiError> handleResponseStatus(ResponseStatusException exception) {
        HttpStatus status = HttpStatus.valueOf(exception.getStatusCode().value());
        String code = status == HttpStatus.BAD_REQUEST ? "INVALID_REQUEST" : status == HttpStatus.FORBIDDEN ? "FORBIDDEN" : "NOT_FOUND";
        String message = status == HttpStatus.BAD_REQUEST ? "Request parameters are invalid." : status == HttpStatus.FORBIDDEN ? "You are not allowed to perform this action." : "Requested entity was not found.";
        return error(status, code, message);
    }

    @ExceptionHandler(InvalidCredentialsException.class)
    public ResponseEntity<ApiError> handleInvalidCredentials(InvalidCredentialsException exception) {
        return error(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiError> handleNotFound(NoResourceFoundException exception) {
        return error(HttpStatus.NOT_FOUND, "NOT_FOUND", "Requested entity was not found.");
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleUnexpected(Exception exception) {
        List<String> exceptionTypes = new ArrayList<>();
        for (Throwable cause = exception; cause != null && exceptionTypes.size() < 5; cause = cause.getCause()) {
            exceptionTypes.add(cause.getClass().getSimpleName());
            if (cause instanceof SQLException sqlException && sqlException.getSQLState() != null) {
                log.error("API database error SQLState: {}", sqlException.getSQLState());
            }
        }
        log.error("Unhandled API error types: {}", String.join(" -> ", exceptionTypes));
        return error(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "An unexpected error occurred.");
    }

    private ResponseEntity<ApiError> error(HttpStatus status, String code, String message) {
        return ResponseEntity.status(status).body(new ApiError(code, message, null));
    }
}
