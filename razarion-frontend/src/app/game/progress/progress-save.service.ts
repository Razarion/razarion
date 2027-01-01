import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {MessageService} from 'primeng/api';
import {CockpitDisplayService} from '../cockpit/cockpit-display.service';
import {UserService} from '../../auth/user.service';

export type ProgressLinkResult = 'SENT' | 'INVALID_EMAIL' | 'TOO_MANY' | 'REGISTERED' | 'FAILED' | 'NOT_IN_GAME' | 'BUSY';

/**
 * The level that comes with quest 404, the last one of level 10. Offered at level 9 - the first level
 * off the noob island - the modal landed in the middle of quests 489/490/396, and 396 went from 85 to
 * 77 % from the day it came (2026-11-17). At level 10 (from 2026-11-29) it came 45 s after the level-up,
 * in the middle of quest 403 (kill a Spire): of 9 players who did not pass 403 2026-12-02..04, 7 got
 * the offer there and 6 of them did nothing after it; level 10 was finished within 15 minutes by 12 of
 * 32. At the level-up to 11 (from 2026-12-04) quest 403 was back to 90 %, but the offer came 5 s into
 * quest 405 (unlock an item), the first of level 11: 405 went from 97 to 79 % (30/38,
 * 2026-12-04..09), every one of the 8 who stopped there had the window. Now it comes once 405 is passed,
 * as 419 (build 9 Vipers) begins - a quest of waiting for the factory, nothing to find on screen.
 * There 2026-12-15..18 10 of 53 stopped the moment it came (before 4 of 77), 419 went from 90 to 74 %.
 * And it brings little: since 2026-11-17 509 players got the offer, 131 gave an address, 32 opened
 * the link, 6 of them came back another day - mostly players far on (now level 11-17). So it comes to
 * those who stayed: once quest 492 is passed. It was the last quest of level 12; since Nemesis
 * (2026-12-29) it is the last of level 13, which begins with quest 417 (unlock an item) - and until
 * 2027-01-01 the offer still came at level 13, over the unlock quest and its tip.
 */
export const PROGRESS_OFFER_LEVEL = 14;
/** The last quest of the level before {@link PROGRESS_OFFER_LEVEL}: passing it opens that level. */
export const PROGRESS_OFFER_AFTER_QUEST = 492;
/** A page that opens on the level or later. */
const OFFER_DELAY_MILLIS = 45000;
/** Passing the quest or reaching a later level: after the splash ("Quest passed" and the next quest, 3 s). */
const LEVEL_UP_DELAY_MILLIS = 3500;
const BLOCKED_POLL_MILLIS = 500;
const OFFERED_STORAGE_KEY = 'raz.progressSaveOffered';

/**
 * "Save your progress" for players without an account: an address, a link by mail, no password. The
 * server keeps only a fingerprint of the address - see ProgressSaveService on the server. Opening the
 * link lands on /game?progress=saved|welcome|expired, which {@link #announceLinkOutcome} turns into a
 * toast.
 */
@Injectable({
  providedIn: 'root'
})
export class ProgressSaveService {
  saved = false;
  /** Whether "Continue with Facebook" is configured on the server. */
  facebook = false;
  private offerTimer: ReturnType<typeof setTimeout> | null = null;
  private stateLoaded = false;
  private lastLevel: number | null = null;
  /** Whether {@link PROGRESS_OFFER_AFTER_QUEST} was in the quest panel on this page. */
  private sawGateQuest = false;
  private blocked: () => boolean = () => false;
  /** How the open dialog is being closed, see {@link #close}; null = the cross or Escape. */
  private closedHow: string | null = null;
  private linkRequested = false;

  constructor(private httpClient: HttpClient,
              private cockpitDisplayService: CockpitDisplayService,
              private userService: UserService,
              private messageService: MessageService) {
  }

  /** Nothing to offer to a password account, it is safe already. */
  get applies(): boolean {
    return !this.userService.isLoggedIn();
  }

  async loadState(): Promise<void> {
    if (!this.applies) {
      return;
    }
    try {
      const state = await firstValueFrom(this.httpClient.get<{ saved: boolean, facebook?: boolean }>('/rest/progress/state'));
      this.saved = !!state?.saved;
      this.facebook = !!state?.facebook;
      this.stateLoaded = true;
    } catch (e) {
      console.warn('progress state', e);
    }
  }

  async requestLink(email: string): Promise<ProgressLinkResult> {
    this.linkRequested = true;
    try {
      const answer = await firstValueFrom(this.httpClient.post<{ result: ProgressLinkResult }>('/rest/progress/request-link', {email}));
      return answer?.result ?? 'FAILED';
    } catch (e) {
      console.warn('progress link', e);
      return 'FAILED';
    }
  }

  /** Closes the dialog from inside it; how: BUTTON ("Continue playing") or LOGIN. */
  close(how: string): void {
    this.closedHow = how;
    this.cockpitDisplayService.showSaveProgressDialog = false;
  }

  /**
   * The dialog is gone, however it was closed: recorded unless a link was asked for (that one is
   * recorded already, PROGRESS_LINK_SENT). Tells whether players who stop at the offer closed it at all.
   */
  onDialogHidden(): void {
    const how = this.closedHow ?? 'X';
    this.closedHow = null;
    if (this.linkRequested) {
      this.linkRequested = false;
      return;
    }
    this.httpClient.post('/rest/progress/closed', null, {params: {how}}).subscribe({error: () => undefined});
  }

  /** Off to Facebook and back - the game page is left for that moment, the progress is on the server. */
  continueWithFacebook(): void {
    window.location.href = '/rest/progress/facebook/start';
  }

  open(where: string): void {
    this.closedHow = null;
    this.linkRequested = false;
    this.cockpitDisplayService.showSaveProgressDialog = true;
    this.httpClient.post('/rest/progress/offered', null, {params: {where}}).subscribe({error: () => undefined});
  }

  /** Whether the level-up splash or another splash covers the middle of the screen right now. */
  setBlocked(blocked: () => boolean): void {
    this.blocked = blocked;
  }

  /**
   * Once per browser, and only once there is something to lose. Passing quest 492 opens level 14, and
   * the offer comes as soon as the level-up splash is gone. A page that opens on level 14 or later
   * offers it a while after loading.
   */
  onLevel(levelNumber: number): void {
    const previous = this.lastLevel;
    this.lastLevel = levelNumber;
    this.consider(previous !== null && levelNumber > previous);
  }

  /** The quest the quest panel shows now, null for none. */
  onQuest(questId: number | null): void {
    if (questId === PROGRESS_OFFER_AFTER_QUEST) {
      this.sawGateQuest = true;
    }
  }

  private get due(): boolean {
    return this.lastLevel !== null && this.lastLevel >= PROGRESS_OFFER_LEVEL;
  }

  /** @param justNow the player got there on this page - right after the splash, not a while after loading */
  private consider(justNow: boolean): void {
    if (this.offerTimer || !this.due || !this.applies || this.wasOffered()) {
      return;
    }
    const where = justNow && this.sawGateQuest ? 'AFTER_QUEST_' + PROGRESS_OFFER_AFTER_QUEST : 'LEVEL_' + this.lastLevel;
    this.offerTimer = setTimeout(() => this.offerWhenFree(where), justNow ? LEVEL_UP_DELAY_MILLIS : OFFER_DELAY_MILLIS);
  }

  private offerWhenFree(where: string): void {
    if (this.blocked()) {
      this.offerTimer = setTimeout(() => this.offerWhenFree(where), BLOCKED_POLL_MILLIS);
      return;
    }
    if (this.stateLoaded && !this.saved && !this.wasOffered() && !this.cockpitDisplayService.showSaveProgressDialog) {
      this.markOffered();
      this.open(where);
    }
  }

  /** Reads ?progress= left by the mail link, says how it went, and takes it off the address bar. */
  announceLinkOutcome(): void {
    let outcome: string | null = null;
    try {
      const url = new URL(window.location.href);
      outcome = url.searchParams.get('progress');
      if (!outcome) {
        return;
      }
      url.searchParams.delete('progress');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    } catch (e) {
      return;
    }
    if (outcome === 'saved') {
      this.saved = true;
      this.markOffered();
      this.messageService.add({severity: 'success', summary: 'Progress saved', detail: 'Continue on any device: use the same email or Facebook login under "Save progress" there.', life: 10000});
    } else if (outcome === 'welcome') {
      this.saved = true;
      this.markOffered();
      this.messageService.add({severity: 'success', summary: 'Welcome back', detail: 'You continue your saved game.', life: 8000});
    } else if (outcome === 'account') {
      this.messageService.add({severity: 'success', summary: 'Signed in', detail: 'You are in your Razarion account.', life: 8000});
    } else if (outcome === 'cancelled') {
      this.messageService.add({severity: 'info', summary: 'Not saved', detail: 'Facebook login was cancelled. Your game goes on as before.', life: 8000});
    } else if (outcome === 'failed') {
      this.messageService.add({severity: 'warn', summary: 'Not saved', detail: 'Facebook login did not work. Please try again, or use your email.', life: 10000});
    } else if (outcome === 'expired') {
      this.messageService.add({severity: 'warn', summary: 'Link expired', detail: 'That link was used already or is too old. Ask for a new one under "Save progress".', life: 10000});
    }
  }

  private wasOffered(): boolean {
    try {
      return localStorage.getItem(OFFERED_STORAGE_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  private markOffered(): void {
    try {
      localStorage.setItem(OFFERED_STORAGE_KEY, '1');
    } catch (e) {
      // Private mode or blocked storage: the offer may come once more, nothing worse.
    }
  }
}
