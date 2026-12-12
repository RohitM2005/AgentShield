package com.agentshield.controlledfiles;

import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ExecuteFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.LookupReply;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.ReceiptLookupFrame;
import com.agentshield.controlledfiles.ControlledFileWorkerFrames.WorkerReadyFrame;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

@Component
public class ProcessControlledFileWorkerClient implements ControlledFileWorkerClient {
    private static final Logger log = LoggerFactory.getLogger(ProcessControlledFileWorkerClient.class);
    private static final Set<String> ALLOWED_ENV_KEYS = Set.of(
            "SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP", "LOCALAPPDATA", "USERPROFILE", "PATHEXT");

    private record FrameEvent(String line, boolean eof, boolean protocolError) {
    }

    private final ControlledFileProperties properties;
    private final Object monitor = new Object();

    private Process process;
    private BufferedWriter stdin;
    private BlockingQueue<FrameEvent> incoming;
    private WorkerReadyFrame readyFrame;

    public ProcessControlledFileWorkerClient(ControlledFileProperties properties) {
        this.properties = properties;
    }

    @Override
    public boolean isEnabled() {
        return properties.isWorkerEnabled() && properties.getWorkerScriptPath() != null
                && !properties.getWorkerScriptPath().isBlank();
    }

    @Override
    public Optional<WorkerReadyFrame> startNewWorker() {
        synchronized (monitor) {
            stopCurrentProcessLocked();
            if (!isEnabled()) {
                return Optional.empty();
            }
            Path scriptPath = Path.of(properties.getWorkerScriptPath());
            if (!Files.isRegularFile(scriptPath)) {
                log.error("Controlled-file worker script path does not exist or is not a regular file.");
                return Optional.empty();
            }
            try {
                ProcessBuilder builder = new ProcessBuilder(
                        properties.getPythonExecutable(), "-u", scriptPath.toAbsolutePath().toString());
                builder.redirectErrorStream(false);
                Map<String, String> childEnv = builder.environment();
                Map<String, String> parentEnv = System.getenv();
                childEnv.clear();
                for (Map.Entry<String, String> entry : parentEnv.entrySet()) {
                    if (ALLOWED_ENV_KEYS.contains(entry.getKey().toUpperCase())) {
                        childEnv.put(entry.getKey(), entry.getValue());
                    }
                }
                childEnv.put("PYTHONIOENCODING", "utf-8");

                Process started = builder.start();
                LinkedBlockingQueue<FrameEvent> queue = new LinkedBlockingQueue<>(32);
                startStdoutReader(started.getInputStream(), queue);
                startStderrDrain(started.getErrorStream());

                this.process = started;
                this.stdin = new BufferedWriter(new OutputStreamWriter(started.getOutputStream(), StandardCharsets.UTF_8));
                this.incoming = queue;

                String readyLine = pollFrameLineLocked(properties.getWorkerStartTimeoutMs());
                WorkerReadyFrame ready = ControlledFileWorkerFrames.parseWorkerReady(readyLine);
                this.readyFrame = ready;
                log.info("Controlled-file worker initialized sandbox={}", ready.sandboxInstanceId());
                return Optional.of(ready);
            } catch (Exception ex) {
                log.error("Failed starting controlled-file worker process: {}", ex.getClass().getSimpleName());
                stopCurrentProcessLocked();
                return Optional.empty();
            }
        }
    }

    @Override
    public Optional<WorkerReadyFrame> activeWorkerReady() {
        synchronized (monitor) {
            if (process != null && process.isAlive() && readyFrame != null) {
                return Optional.of(readyFrame);
            }
            return Optional.empty();
        }
    }

    @Override
    public boolean isAlive(UUID sandboxInstanceId) {
        synchronized (monitor) {
            return process != null && process.isAlive() && readyFrame != null
                    && readyFrame.sandboxInstanceId().equals(sandboxInstanceId);
        }
    }

    @Override
    public Optional<ReceiptFrame> dispatchExecute(ExecuteFrame frame) {
        synchronized (monitor) {
            if (!isAlive(frame.sandboxInstanceId())) {
                return Optional.empty();
            }
            try {
                String payload = ControlledFileWorkerFrames.encodeExecute(frame);
                sendLineLocked(payload);
                long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(properties.getPipeIoTimeoutMs());
                while (true) {
                    long remainingMs = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()));
                    String replyLine = pollFrameLineLocked(remainingMs);
                    if (replyLine == null) {
                        return Optional.empty();
                    }
                    ReceiptFrame receipt = ControlledFileWorkerFrames.parseReceipt(replyLine);
                    if (frame.executionId().equals(receipt.executionId())) {
                        return Optional.of(receipt);
                    }
                    if (System.nanoTime() >= deadline) {
                        return Optional.empty();
                    }
                }
            } catch (ControlledFileWorkerFrames.ControlledFileWorkerProtocolException ex) {
                log.warn("Rejected invalid worker receipt frame executionId={}", frame.executionId());
                stopCurrentProcessLocked();
                return Optional.empty();
            } catch (Exception ex) {
                log.warn("Worker execute dispatch failed cleanly executionId={} type={}",
                        frame.executionId(), ex.getClass().getSimpleName());
                return Optional.empty();
            }
        }
    }

    @Override
    public Optional<LookupReply> lookupReceipt(ReceiptLookupFrame frame) {
        synchronized (monitor) {
            if (!isAlive(frame.sandboxInstanceId())) {
                return Optional.empty();
            }
            try {
                String payload = ControlledFileWorkerFrames.encodeLookup(frame);
                sendLineLocked(payload);
                long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(properties.getPipeIoTimeoutMs());
                while (true) {
                    long remainingMs = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()));
                    String replyLine = pollFrameLineLocked(remainingMs);
                    if (replyLine == null) {
                        return Optional.empty();
                    }
                    LookupReply reply = ControlledFileWorkerFrames.parseLookupReply(replyLine);
                    UUID replyExecutionId = reply.isReceipt()
                            ? reply.receipt().executionId()
                            : reply.status().executionId();
                    if (frame.executionId().equals(replyExecutionId)) {
                        return Optional.of(reply);
                    }
                    if (System.nanoTime() >= deadline) {
                        return Optional.empty();
                    }
                }
            } catch (ControlledFileWorkerFrames.ControlledFileWorkerProtocolException ex) {
                log.warn("Rejected invalid worker lookup reply executionId={}", frame.executionId());
                stopCurrentProcessLocked();
                return Optional.empty();
            } catch (Exception ex) {
                log.warn("Worker receipt lookup failed executionId={} type={}",
                        frame.executionId(), ex.getClass().getSimpleName());
                return Optional.empty();
            }
        }
    }

    @Override
    public void stopWorker(UUID sandboxInstanceId) {
        synchronized (monitor) {
            if (readyFrame == null || sandboxInstanceId == null || readyFrame.sandboxInstanceId().equals(sandboxInstanceId)) {
                stopCurrentProcessLocked();
            }
        }
    }

    @PreDestroy
    public void shutdown() {
        synchronized (monitor) {
            stopCurrentProcessLocked();
        }
    }

    private void sendLineLocked(String payload) throws IOException {
        stdin.write(payload);
        stdin.write('\n');
        stdin.flush();
    }

    private String pollFrameLineLocked(long timeoutMs) throws InterruptedException {
        FrameEvent event = incoming.poll(timeoutMs, TimeUnit.MILLISECONDS);
        if (event == null) {
            return null;
        }
        if (event.protocolError()) {
            throw new ControlledFileWorkerFrames.ControlledFileWorkerProtocolException(
                    "Worker frame violated size or framing rules.");
        }
        if (event.eof()) {
            stopCurrentProcessLocked();
            return null;
        }
        return event.line();
    }

    private static void startStdoutReader(InputStream out, BlockingQueue<FrameEvent> queue) {
        Thread reader = new Thread(() -> {
            try {
                while (true) {
                    String line = readBoundedLine(out);
                    if (line == null) {
                        queue.offer(new FrameEvent(null, true, false));
                        return;
                    }
                    if (!queue.offer(new FrameEvent(line, false, false), 5, TimeUnit.SECONDS)) {
                        queue.clear();
                        queue.offer(new FrameEvent(null, false, true));
                        return;
                    }
                }
            } catch (ControlledFileWorkerFrames.ControlledFileWorkerProtocolException ex) {
                queue.offer(new FrameEvent(null, false, true));
            } catch (Exception ex) {
                queue.offer(new FrameEvent(null, true, false));
            }
        }, "controlled-file-stdout-reader");
        reader.setDaemon(true);
        reader.start();
    }

    private static String readBoundedLine(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream(256);
        int b;
        while ((b = input.read()) != -1) {
            if (b == '\n') {
                return buffer.toString(StandardCharsets.UTF_8);
            }
            if (b == '\r') {
                continue;
            }
            buffer.write(b);
            if (buffer.size() > ControlledFileWorkerFrames.MAX_FRAME_BYTES) {
                throw new ControlledFileWorkerFrames.ControlledFileWorkerProtocolException(
                        "Worker frame exceeded maximum allowed byte length.");
            }
        }
        return buffer.size() == 0 ? null : buffer.toString(StandardCharsets.UTF_8);
    }

    private static void startStderrDrain(InputStream err) {
        Thread drain = new Thread(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(err, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (!line.isBlank()) {
                        log.debug("Controlled-file worker stderr event recorded (length={})", line.length());
                    }
                }
            } catch (IOException ignored) {
            }
        }, "controlled-file-stderr");
        drain.setDaemon(true);
        drain.start();
    }

    private void stopCurrentProcessLocked() {
        readyFrame = null;
        if (stdin != null) {
            try {
                stdin.close();
            } catch (IOException ignored) {
            }
            stdin = null;
        }
        if (process != null) {
            try {
                if (!process.waitFor(500, TimeUnit.MILLISECONDS)) {
                    process.destroyForcibly();
                    process.waitFor(2, TimeUnit.SECONDS);
                }
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
                process.destroyForcibly();
            }
            process = null;
        }
        if (incoming != null) {
            incoming.clear();
            incoming = null;
        }
    }
}
