package com.btxtech.server.rest.editor;

import com.btxtech.server.model.history.QuestPassRate;
import com.btxtech.server.service.history.QuestPassRateService;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.List;

/** The pass rates next to the quests in the studio. */
@RestController
@RequestMapping("/rest/editor/quest-pass-rate")
public class QuestPassRateController {
    /** The longest the history keeps quest events */
    private static final int MAX_DAYS = 90;
    private final QuestPassRateService questPassRateService;

    public QuestPassRateController(QuestPassRateService questPassRateService) {
        this.questPassRateService = questPassRateService;
    }

    @PreAuthorize("hasAuthority('ADMIN')")
    @GetMapping(value = "{days}", produces = MediaType.APPLICATION_JSON_VALUE)
    public List<QuestPassRate> load(@PathVariable("days") int days) {
        return questPassRateService.load(Duration.ofDays(Math.max(1, Math.min(days, MAX_DAYS))));
    }
}
