package com.agentshield.controlledfiles;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "agentshield.controlled-files")
public class ControlledFileProperties {
    private boolean workerEnabled = false;
    private String pythonExecutable = "python";
    private String workerScriptPath = "";
    private long workerStartTimeoutMs = 5000L;
    private long pipeIoTimeoutMs = 5000L;
    private long approvalTtlSeconds = 600L;
    private long claimTtlSeconds = 90L;

    public boolean isWorkerEnabled() {
        return workerEnabled;
    }

    public void setWorkerEnabled(boolean workerEnabled) {
        this.workerEnabled = workerEnabled;
    }

    public String getPythonExecutable() {
        return pythonExecutable;
    }

    public void setPythonExecutable(String pythonExecutable) {
        this.pythonExecutable = pythonExecutable;
    }

    public String getWorkerScriptPath() {
        return workerScriptPath;
    }

    public void setWorkerScriptPath(String workerScriptPath) {
        this.workerScriptPath = workerScriptPath;
    }

    public long getWorkerStartTimeoutMs() {
        return workerStartTimeoutMs;
    }

    public void setWorkerStartTimeoutMs(long workerStartTimeoutMs) {
        this.workerStartTimeoutMs = workerStartTimeoutMs;
    }

    public long getPipeIoTimeoutMs() {
        return pipeIoTimeoutMs;
    }

    public void setPipeIoTimeoutMs(long pipeIoTimeoutMs) {
        this.pipeIoTimeoutMs = pipeIoTimeoutMs;
    }

    public long getApprovalTtlSeconds() {
        return approvalTtlSeconds;
    }

    public void setApprovalTtlSeconds(long approvalTtlSeconds) {
        this.approvalTtlSeconds = approvalTtlSeconds;
    }

    public long getClaimTtlSeconds() {
        return claimTtlSeconds;
    }

    public void setClaimTtlSeconds(long claimTtlSeconds) {
        this.claimTtlSeconds = claimTtlSeconds;
    }
}
