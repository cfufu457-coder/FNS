package org.fnsvault.fns;

import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/** Exercises the Android runtime's Voice objects with no actual audio/network. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, manifest=Config.NONE)
public class OfflineSpeechSelectionTest {
    private static Voice voice(String name, String lang, boolean network, boolean missing) {
        Set<String> features = new HashSet<>();
        if (missing) features.add(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
        return new Voice(name, Locale.forLanguageTag(lang), Voice.QUALITY_NORMAL,
                Voice.LATENCY_NORMAL, network, features);
    }

    @Test public void onlyInstalledOfflineVoicesInLanguageAreSelected() {
        Voice network = voice("cloud", "ru-RU", true, false);
        Voice missing = voice("missing", "ru-RU", false, true);
        Voice wrong = voice("wrong", "en-US", false, false);
        Set<Voice> voices = new HashSet<>();
        Collections.addAll(voices, network, missing, wrong);
        assertNull(OfflineSpeech.select(voices, Locale.forLanguageTag("ru-RU")));
        Voice local = voice("local", "ru-RU", false, false);
        Voice localVariant = voice("variant", "ru-UA", false, false);
        Collections.addAll(voices, local, localVariant);
        assertSame(local, OfflineSpeech.select(voices, Locale.forLanguageTag("ru-RU")));
        assertSame(localVariant, OfflineSpeech.select(voices, Locale.forLanguageTag("ru-UA")));
        assertNull(OfflineSpeech.select(voices, Locale.GERMAN));
    }

    @Test public void dismissalStopsInFlightRequestsBeforeEngineInitialization() {
        ArrayList<String> replies = new ArrayList<>();
        OfflineSpeech system = new OfflineSpeech(RuntimeEnvironment.getApplication(),
                (id, spoken) -> replies.add(id + ":" + spoken));
        system.foreground(true);
        system.stopThrough(7);
        // A message that was waiting behind a long file action must not replay
        // after the caption has already been dismissed.
        system.request(7, "Поздняя реплика", "ru");
        assertEquals(Collections.singletonList("7:false"), replies);
        system.close();
        system.request(8, "Запуск после закрытия", "ru");
        assertEquals("8:false", replies.get(1));
    }
}
