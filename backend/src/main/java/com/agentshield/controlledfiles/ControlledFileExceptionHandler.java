package com.agentshield.controlledfiles;

import com.agentshield.common.api.ApiError;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice(assignableTypes = ControlledFileController.class)
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ControlledFileExceptionHandler {

    @ExceptionHandler(ControlledFileApiException.class)
    public ResponseEntity<ApiError> handleControlledFileApi(ControlledFileApiException exception) {
        return ResponseEntity.status(exception.status())
                .body(new ApiError(exception.code(), exception.getMessage(), null));
    }
}
