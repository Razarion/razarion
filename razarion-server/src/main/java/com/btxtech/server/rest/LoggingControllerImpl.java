package com.btxtech.server.rest;

import com.btxtech.shared.dto.LogRecordInfo;
import com.btxtech.shared.dto.StackTraceElementLogInfo;
import com.btxtech.shared.dto.ThrownLogInfo;
import com.btxtech.shared.rest.LoggingController;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.List;

import static com.btxtech.shared.CommonUrl.*;

@RestController
@RequestMapping(APPLICATION_PATH + "/" + REMOTE_LOGGING)
public class LoggingControllerImpl implements LoggingController {
    /** A [RenderTelemetry] line is about 1.3k; anything far beyond that is not ours. */
    private static final int MAX_TELEMETRY_LENGTH = 4000;
    private final Logger logger = LoggerFactory.getLogger(LoggingControllerImpl.class);

    @Override
    @PostMapping(value = LOGGING_SIMPLE, consumes = MediaType.TEXT_PLAIN_VALUE)
    public void simpleLogger(String logString) {
        logger.warn("GWT simpleLogger: " + logString);
    }

    @Override
    @PostMapping(value = LOGGING_JSON, consumes = MediaType.APPLICATION_JSON_VALUE)
    public void jsonLogger(@RequestBody LogRecordInfo logRecordInfo) {
        String s = "Gwt Message: " + logRecordInfo.getMessage();
        if (logRecordInfo.getThrown() != null) {
            s += "\n - Thrown: " + thrownToString(setupThrown(logRecordInfo.getThrown()));
        }
        s += "\n - Logger name: " + logRecordInfo.getLoggerName();
        s += "\n - GWT module name: " + logRecordInfo.getGwtModuleName();
        s += "\n - GWT strong name: " + logRecordInfo.getGwtStrongName();
        logger.warn(s);
    }

    @PostMapping(value = "angularJsonLogger", consumes = MediaType.APPLICATION_JSON_VALUE)
    public void angularJsonLogger(@RequestBody LogRecordInfo logRecordInfo) {
        String s = "Angular Message: " + logRecordInfo.getMessage();
        s += "\n - Level: " + logRecordInfo.getLevel();
        s += "\n - Millis: " + logRecordInfo.getMillis();
        s += "\n - Logger name: " + logRecordInfo.getLoggerName();
        s += "\n - Device: " + device(logRecordInfo);
        logger.warn(s);
    }

    /**
     * Periodic measurement lines from a client: [RenderTelemetry], [PlanetServiceTracker],
     * [PathingServiceTracker] (see telemetry.ts). One log line each, at info - they are
     * measurements, not warnings - with the device appended in the same form as the forwarded
     * console lines.
     */
    @PostMapping(value = "telemetry", consumes = MediaType.APPLICATION_JSON_VALUE)
    public void telemetry(@RequestBody LogRecordInfo logRecordInfo) {
        String message = logRecordInfo.getMessage();
        if (message == null || message.isEmpty()) {
            return;
        }
        if (message.length() > MAX_TELEMETRY_LENGTH) {
            message = message.substring(0, MAX_TELEMETRY_LENGTH);
        }
        logger.info("Telemetry: {} device: {}", message.replace('\n', ' '), device(logRecordInfo));
    }

    /**
     * One grep-able line per record. Every forwarded client line carries it, so a Loki query can
     * group tick timings, stalls and errors by device instead of guessing from the locale.
     */
    private String device(LogRecordInfo logRecordInfo) {
        return "cores=" + orUnknown(logRecordInfo.getHardwareConcurrency())
                + " memGB=" + orUnknown(logRecordInfo.getDeviceMemory())
                + " ua=" + orUnknown(logRecordInfo.getUserAgent());
    }

    private String orUnknown(Object value) {
        return value != null ? value.toString() : "?";
    }

    private String thrownToString(Throwable throwable) {
        StringWriter sw = new StringWriter();
        PrintWriter pw = new PrintWriter(sw);
        throwable.printStackTrace(pw);
        return sw.toString();
    }

    private Throwable setupThrown(ThrownLogInfo thrownLogInfo) {
        Throwable throwable;
        if (thrownLogInfo.getCause() != null) {
            throwable = new Throwable(thrownLogInfo.getClassInfo() + ": " + thrownLogInfo.getMessage(), setupThrown(thrownLogInfo.getCause()));
        } else {
            throwable = new Throwable(thrownLogInfo.getClassInfo() + ": " + thrownLogInfo.getMessage());
        }
        throwable.setStackTrace(setupStackTrace(thrownLogInfo.getStackTrace()));
        return throwable;
    }

    private StackTraceElement[] setupStackTrace(List<StackTraceElementLogInfo> elementLogInfos) {
        if (elementLogInfos == null || elementLogInfos.isEmpty()) {
            return null;
        }
        StackTraceElement[] stackTraceElements = new StackTraceElement[elementLogInfos.size()];
        for (int i = 0; i < elementLogInfos.size(); i++) {
            StackTraceElementLogInfo elementLogInfo = elementLogInfos.get(i);
            stackTraceElements[i] = new StackTraceElement(elementLogInfo.getDeclaringClass(), elementLogInfo.getMethodName(), elementLogInfo.getFileName(), elementLogInfo.getLineNumber());
        }
        return stackTraceElements;
    }
}
