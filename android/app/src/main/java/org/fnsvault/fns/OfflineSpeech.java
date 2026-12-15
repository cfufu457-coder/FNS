package org.fnsvault.fns;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;

import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

/** Optional local playback of short Cfufix captions. No speech engine is
 * initialized unless the operator asks, and we never substitute a network
 * voice or trigger a language download. All TTS calls are on the UI thread. */
final class OfflineSpeech {
    interface Completion { void result(long id, boolean spoken); }

    private final Context context;
    private final Completion completion;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final AtomicLong stoppedThrough = new AtomicLong();
    private TextToSpeech engine;
    private long playingId;
    private boolean ready, tried, closed, foreground;
    private Pending pending;

    private static final class Pending {
        final long id;
        final String text;
        final Locale locale;
        Pending(long id, String text, Locale locale) {
            this.id = id;
            this.text = text;
            this.locale = locale;
        }
    }

    OfflineSpeech(Context context, Completion completion) {
        this.context = context.getApplicationContext();
        this.completion = completion;
    }

    static Voice select(Set<Voice> candidates, Locale locale) {
        if (candidates == null || locale.getLanguage().isEmpty()) return null;
        Voice best = null;
        int score = Integer.MIN_VALUE;
        for (Voice v : candidates) {
            if (v == null || v.getLocale() == null || v.isNetworkConnectionRequired() ||
                !locale.getLanguage().equals(v.getLocale().getLanguage())) continue;
            Set<String> features = v.getFeatures();
            if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
            int candidate = (v.getLocale().equals(locale) ? 10000 : 0)
                    + v.getQuality() - v.getLatency() / 4;
            if (best == null || candidate > score ||
                    (candidate == score && v.getName().compareTo(best.getName()) < 0)) {
                best = v;
                score = candidate;
            }
        }
        return best;
    }

    void foreground(boolean visible) {
        foreground = visible;
        if (!visible) stopNow();
    }

    void request(long id, String text, String tag) {
        if (!foreground || closed || id <= stoppedThrough.get() || text.isEmpty() || text.length() > 400) {
            completion.result(id, false);
            return;
        }
        clearPending();
        Pending request = new Pending(id, text, Locale.forLanguageTag(tag));
        pending = request;
        if (ready) {
            play();
        } else if (!tried) {
            tried = true;
            try {
                engine = new TextToSpeech(context, code -> ui.post(() -> initialized(code)));
            } catch (RuntimeException unavailable) {
                clearPending();
            }
        } else if (engine == null) {
            clearPending();
        }
        // A slow system engine may finish loading after the subtitle is gone.
        // Never speak an expired caption, queue it up later, or hold the tour.
        ui.postDelayed(() -> { if (pending == request) clearPending(); }, 1800);
    }

    private void initialized(int status) {
        if (closed || engine == null) return;
        try {
            // A user-added arbitrary engine is not assumed to be a trusted
            // offline voice. Accept the active device system engine only.
            String owner = engine.getDefaultEngine();
            ApplicationInfo info = context.getPackageManager().getApplicationInfo(owner, 0);
            ready = status == TextToSpeech.SUCCESS &&
                    (info.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0;
        } catch (PackageManager.NameNotFoundException | RuntimeException unavailable) {
            ready = false;
        }
        if (ready) play();
        else {
            clearPending();
            shutdownEngine();
        }
    }

    private void play() {
        Pending request = pending;
        pending = null;
        if (request == null) return;
        boolean spoken = false;
        if (ready && foreground && !closed && request.id > stoppedThrough.get()) {
            try {
                Voice voice = select(engine.getVoices(), request.locale);
                if (voice != null && engine.setVoice(voice) == TextToSpeech.SUCCESS) {
                    Voice actual = engine.getVoice();
                    if (actual != null && voice.getName().equals(actual.getName()) &&
                        !actual.isNetworkConnectionRequired() &&
                        request.id > stoppedThrough.get()) {
                        Bundle params = new Bundle();
                        spoken = engine.speak(request.text, TextToSpeech.QUEUE_FLUSH, params,
                                "fns-mascot-" + request.id) == TextToSpeech.SUCCESS;
                        if (spoken) playingId = request.id;
                    }
                }
            } catch (RuntimeException unavailable) { /* subtitle fallback */ }
        }
        completion.result(request.id, spoken);
    }

    /** Called directly from the JS interface, even if file I/O is in flight. */
    void stopThrough(long id) {
        if (id < 0 || id > 9_007_199_254_740_991L) return;
        stoppedThrough.accumulateAndGet(id, Math::max);
        ui.post(() -> {
            // An older dismissal arriving after a brand-new speech mode
            // must not cancel the user's newer request.
            if (pending != null && pending.id <= stoppedThrough.get()) clearPending();
            if (engine != null && playingId <= stoppedThrough.get()) {
                try { engine.stop(); } catch (RuntimeException unavailable) { /* already stopped */ }
                playingId = 0;
            }
        });
    }

    private void clearPending() {
        Pending request = pending;
        pending = null;
        if (request != null) completion.result(request.id, false);
    }

    private void stopNow() {
        clearPending();
        playingId = 0;
        if (engine != null) {
            try { engine.stop(); } catch (RuntimeException unavailable) { /* already stopped */ }
        }
    }

    private void shutdownEngine() {
        TextToSpeech current = engine;
        engine = null;
        ready = false;
        if (current != null) {
            try { current.shutdown(); } catch (RuntimeException unavailable) { /* already stopped */ }
        }
    }

    void close() {
        closed = true;
        stopNow();
        shutdownEngine();
    }
}
