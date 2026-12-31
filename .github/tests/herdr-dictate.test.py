import os
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import wave
from collections import namedtuple
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

sys.dont_write_bytecode = True  # chezmoi would install a __pycache__ beside dictate.py
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "dot_config/herdr-app/mods/dictate"))
import dictate
from dictate import (DictateError, cancel, finish, fix_grammar, is_silent, one_line, post,
    recorder_command, speech_dbfs, stop)

LOUD = [16384, -16384] * 8000


class TempDir(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def write_wav(self, samples, name="current.wav"):
        path = self.dir / name
        with wave.open(str(path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes(struct.pack(f"<{len(samples)}h", *samples))
        return path


class Recording(TempDir):
    def test_recorder_has_time_limit(self):
        self.assertEqual(recorder_command(Path("/x/current.wav")),
            ["timeout", "-s", "INT", "300", "pw-record", "--rate", "16000",
             "--channels", "1", "--format", "s16", "/x/current.wav"])

    def test_loudness(self):
        self.assertEqual(speech_dbfs(self.write_wav([0] * 16000)), float("-inf"))
        self.assertEqual(speech_dbfs(self.write_wav([])), float("-inf"))
        word = [0] * 8000 + [16384] * 4800 + [0] * 3200  # 300 ms
        self.assertAlmostEqual(speech_dbfs(self.write_wav(word)), -6.0, delta=0.1)

    def test_a_click_is_not_speech(self):
        click = [0] * 8000 + [16384] * 1600 + [0] * 6400  # 100 ms
        self.assertEqual(speech_dbfs(self.write_wav(click)), float("-inf"))

    def test_silence_limit_fits_this_microphone(self):
        # Measured 2026-12-27: background about -47 dBFS at most, normal speech about -17.
        self.assertGreater(dictate.SILENCE_DBFS, -47 + 6)
        self.assertLess(dictate.SILENCE_DBFS, -17 - 15)

    def levels(self, *parts):
        """A recording made of (dBFS, seconds) parts; None is pure silence."""
        samples = []
        for level, seconds in parts:
            a = 0 if level is None else round(32768 * 10 ** (level / 20))
            samples += [a, -a] * int(seconds * 8000)
        return self.write_wav(samples)

    def test_quiet_speech_on_a_quiet_headset(self):
        # Measured 2026-12-31 on a Bluetooth headset, which first sends a second of pure silence.
        self.assertFalse(is_silent(self.levels((None, 1), (-80, 1), (-55, 2), (-78, 1))))
        self.assertFalse(is_silent(self.levels((None, 1), (-55, 1), (-78, 0.4), (-55, 0.5))))
        self.assertTrue(is_silent(self.levels((None, 1), (-80, 4), (-76, 1))))

    def test_steady_noise_is_not_speech(self):
        self.assertTrue(is_silent(self.levels((-47, 4))))
        self.assertTrue(is_silent(self.levels((None, 1), (-47, 4))))
        self.assertTrue(is_silent(self.levels((-50, 2), (-44, 2))))
        self.assertFalse(is_silent(self.levels((-47, 2), (-17, 1))))

    def test_a_quiet_click_is_not_speech(self):
        self.assertTrue(is_silent(self.levels((-80, 2), (-45, 0.1), (-80, 2))))

    def test_ready_beeps_once_the_microphone_is_on(self):
        (self.dir / "recorder.pid").write_text("1")
        with mock.patch.object(dictate, "play") as play, mock.patch.object(dictate, "READY_SECONDS", 0.2):
            self.write_wav([0, 1, -1] * 5000)
            self.assertEqual(dictate.ready(self.dir), {"status": "waiting"})
            play.assert_not_called()
            self.write_wav([0] * 5000 + [3, -3])
            self.assertEqual(dictate.ready(self.dir), {"status": "ready"})
            play.assert_called_once_with(self.dir, "ready")

    def test_ready_ends_with_the_recording(self):
        with mock.patch.object(dictate, "play") as play:
            self.write_wav(LOUD)
            self.assertEqual(dictate.ready(self.dir), {"status": "waiting"})
            play.assert_not_called()

    def test_the_ready_sound_is_not_speech(self):
        with mock.patch.object(dictate.subprocess, "Popen"):
            for sound in dictate.SOUNDS:
                dictate.play(self.dir, sound)
        self.assertTrue(is_silent(self.dir / "ready.wav"))

    def test_cancel_keeps_failed_recording(self):
        self.write_wav(LOUD)
        self.write_wav(LOUD, "failed.wav")
        cancel(self.dir)
        self.assertFalse((self.dir / "current.wav").exists())
        self.assertTrue((self.dir / "failed.wav").exists())

    def test_stop_without_recording(self):
        self.assertIsNone(stop(self.dir))

    def test_stop_ends_our_recorder(self):
        # Same shape as the real one: our current.wav path is in its command line.
        wav = self.write_wav(LOUD)
        recorder = subprocess.Popen(["sh", "-c", "sleep 30; :", str(wav)], start_new_session=True)
        self.addCleanup(recorder.wait)
        self.addCleanup(recorder.kill)
        # Just after the start its command line can still be empty, and stop() goes by that.
        deadline = time.monotonic() + 2
        while not Path(f"/proc/{recorder.pid}/cmdline").read_bytes() and time.monotonic() < deadline:
            time.sleep(0.001)
        (self.dir / "recorder.pid").write_text(str(recorder.pid))
        self.assertEqual(stop(self.dir), wav)
        self.assertIsNotNone(recorder.wait(timeout=2))
        self.assertFalse((self.dir / "recorder.pid").exists())

    def test_stale_pid_is_not_signalled(self):
        self.sleeper = subprocess.Popen(["sleep", "30"])
        self.addCleanup(self.sleeper.wait)
        self.addCleanup(self.sleeper.kill)
        (self.dir / "recorder.pid").write_text(str(self.sleeper.pid))
        stop(self.dir)
        self.assertIsNone(self.sleeper.poll())


class Playback(TempDir):
    """Media players faked as a dict of name and status."""

    def setUp(self):
        super().setUp()
        self.status = {"music": "Playing", "video": "Paused"}
        self.headset = ["none"]
        for name, value in (
                ("players", lambda status: [p for p, s in self.status.items() if s == status]),
                ("control", lambda p, method: self.status.update({p: {"Pause": "Paused", "Play": "Playing"}[method]})),
                ("headset_state", lambda: self.headset.pop(0) if len(self.headset) > 1 else self.headset[0]),
                ("recorder_command", lambda path: ["sh", "-c", "sleep 30; :", str(path)]),
                ("resume_later", mock.Mock()), ("SETTLED_SECONDS", 0.3)):
            patch = mock.patch.object(dictate, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(dictate._end_recorder, self.dir)

    def test_only_what_played_is_resumed(self):
        dictate.start(self.dir)
        self.assertEqual(self.status, {"music": "Paused", "video": "Paused"})
        cancel(self.dir)
        dictate.resume_later.assert_called_once_with(self.dir)
        dictate.resume(self.dir)
        self.assertEqual(self.status, {"music": "Playing", "video": "Paused"})
        self.assertFalse((self.dir / "paused").exists())

    def test_stop_resumes(self):
        dictate.start(self.dir)
        stop(self.dir)
        dictate.resume_later.assert_called_once_with(self.dir)

    def test_a_new_recording_keeps_the_music_paused(self):
        dictate.start(self.dir)
        cancel(self.dir)
        dictate.start(self.dir)  # before the first one's resume
        self.assertEqual(dictate.resume(self.dir), {"status": "recording"})
        self.assertEqual(self.status["music"], "Paused")
        cancel(self.dir)
        dictate.resume(self.dir)
        self.assertEqual(self.status["music"], "Playing")

    def test_a_stopped_or_closed_player_is_left_alone(self):
        for change in (lambda: self.status.update(music="Stopped"), lambda: self.status.pop("music")):
            self.status["music"] = "Playing"
            dictate.start(self.dir)
            change()
            cancel(self.dir)
            dictate.resume(self.dir)
            self.assertNotEqual(self.status.get("music"), "Playing")

    def test_resume_waits_for_the_headset(self):
        dictate.start(self.dir)
        cancel(self.dir)
        self.headset = ["music", "switching", "switching", "music"]
        began = time.monotonic()
        dictate.resume(self.dir)
        self.assertEqual(self.headset, ["music"])
        self.assertGreater(time.monotonic() - began, 0.6 + 0.3 - 0.05)
        self.assertEqual(self.status["music"], "Playing")

    def test_a_headset_that_never_switches_back(self):
        dictate.start(self.dir)
        cancel(self.dir)
        self.headset = ["switching"]
        with mock.patch.object(dictate, "RESUME_SECONDS", 0.3):
            dictate.resume(self.dir)
        self.assertEqual(self.status["music"], "Playing")


Post = namedtuple("Post", "url body key")


def chat(text, reason="stop"):
    return {"choices": [{"message": {"content": text}, "finish_reason": reason}]}


class Groq(TempDir):
    def setUp(self):
        super().setUp()
        config = self.dir / "config"
        config.mkdir()
        (config / "groq-key").write_text("secret-key\n")
        (config / "words.txt").write_text("Kropka\nHerdr\n")
        self.key_file = config / "groq-key"
        self.write_wav(LOUD)
        self.posts = []
        self.replies = [{"text": " raw text"}, chat("Fixed text.")]
        for name, value in (("CONFIG", config), ("post", self.fake_post), ("play", mock.Mock())):
            patch = mock.patch.object(dictate, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def fake_post(self, url, body, content_type, key, timeout):
        self.posts.append(Post(url, body, key))
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def test_language_and_words_are_sent(self):
        finish(self.dir, "pl")
        self.assertIn(b'name="language"\r\n\r\npl\r\n', self.posts[0].body)
        self.assertIn(b"whisper-large-v3\r\n", self.posts[0].body)
        self.assertIn(b"Kropka", self.posts[0].body)
        self.assertIn(b"in Polish", self.posts[1].body)
        self.assertEqual(self.posts[0].key, "secret-key")

    def test_success_deletes_recording(self):
        self.assertEqual(finish(self.dir, "en"), {"status": "ok", "text": "Fixed text.", "corrected": True})
        self.assertEqual(list(self.dir.glob("*.wav")), [])

    def test_result_is_one_line(self):
        self.replies[1] = chat("One.\nTwo.\r")
        self.assertEqual(finish(self.dir, "en")["text"], "One. Two.")

    def test_silence_never_reaches_groq(self):
        self.write_wav([0] * 16000)
        self.assertEqual(finish(self.dir, "pl"), {"status": "silence"})
        self.assertEqual(self.posts, [])
        self.assertEqual(list(self.dir.glob("*.wav")), [])

    def test_empty_transcript_is_silence(self):
        self.replies = [{"text": " "}]
        self.assertEqual(finish(self.dir, "pl"), {"status": "silence"})

    def test_grammar_failure_uses_original(self):
        self.replies[1] = DictateError("Groq is busy")
        self.assertEqual(finish(self.dir, "en"), {"status": "ok", "text": "raw text", "corrected": False})

    def test_answer_like_output_falls_back(self):
        for reply in (chat("x" * 83), chat(""), chat("Write a", "length"), {"unexpected": 1}):
            self.replies = [reply]
            self.assertIsNone(fix_grammar("write a sort function", "en", "", "k"))

    def test_transcription_failure_keeps_recording(self):
        self.replies.insert(0, DictateError("Can't reach Groq"))
        r = finish(self.dir, "pl")
        self.assertEqual((r["status"], r["message"], r["retry"]), ("error", "Can't reach Groq", True))
        self.assertTrue((self.dir / "failed.wav").exists())
        self.assertEqual(finish(self.dir, "pl", retry=True)["status"], "ok")
        self.assertFalse((self.dir / "failed.wav").exists())

    def test_nothing_to_retry(self):
        r = finish(self.dir, "pl", retry=True)
        self.assertEqual((r["status"], r["retry"]), ("error", False))
        self.assertTrue((self.dir / "current.wav").exists())

    def test_missing_key(self):
        self.key_file.unlink()
        r = finish(self.dir, "pl")
        self.assertIn("~/.config/herdr-dictate/groq-key", r["message"])
        self.assertTrue(r["retry"])
        self.assertTrue((self.dir / "failed.wav").exists())

    def test_recording_survives_a_cancel_during_upload(self):
        # Herdr reloading the mod runs cancel while this process still waits for Groq.
        def post_then_fail(*args):
            cancel(self.dir)
            raise DictateError("Can't reach Groq")
        with mock.patch.object(dictate, "post", post_then_fail):
            self.assertEqual(finish(self.dir, "pl")["retry"], True)
        self.assertEqual(finish(self.dir, "pl", retry=True)["status"], "ok")

    def test_newer_recordings_survive_an_older_upload(self):
        def post_meanwhile(*args):
            if not self.posts:
                self.write_wav(LOUD, "newer.wav").replace(self.dir / "failed.wav")
                self.write_wav(LOUD)
            return self.fake_post(*args)
        self.replies = [{"text": "raw text"}, DictateError("x")]
        with mock.patch.object(dictate, "post", post_meanwhile):
            self.assertEqual(finish(self.dir, "pl")["status"], "ok")
        self.assertTrue((self.dir / "failed.wav").exists())
        self.assertTrue((self.dir / "current.wav").exists())

    def test_words_in_another_encoding(self):
        (dictate.CONFIG / "words.txt").write_bytes("Kropka\nŻółw\n".encode("cp1250"))
        self.assertEqual(finish(self.dir, "pl")["status"], "ok")
        self.assertIn(b"Kropka", self.posts[0].body)

    def test_key_file_that_is_not_text(self):
        self.key_file.write_bytes("secret-key".encode("utf-16"))
        self.assertIn("groq-key", finish(self.dir, "pl")["message"])
        self.assertTrue((self.dir / "failed.wav").exists())


class Text(unittest.TestCase):
    def test_one_line(self):
        self.assertEqual(one_line(" git status\r\n\x1b[31mok\t now "), "git status [31mok now")
        self.assertEqual(one_line("zażółć\u2028gęślą \x9b1m"), "zażółć gęślą 1m")

    def test_http_401(self):
        error = HTTPError("https://api.groq.com/x", 401, "Unauthorized", {}, None)
        with mock.patch("urllib.request.urlopen", side_effect=error):
            with self.assertRaisesRegex(DictateError, "rejected the API key") as e:
                post("https://api.groq.com/x", b"", "application/json", "secret-key", 1)
        self.assertNotIn("secret-key", str(e.exception))

    def test_timeout_covers_the_whole_request(self):
        def slow(*args, **kwargs):  # each step is within the timeout, together they are not
            for _ in range(20):
                time.sleep(0.05)
        began = time.monotonic()
        with mock.patch("urllib.request.urlopen", side_effect=slow):
            with self.assertRaisesRegex(DictateError, "Can't reach Groq"):
                post("https://api.groq.com/x", b"", "application/json", "k", 0.2)
        self.assertLess(time.monotonic() - began, 0.6)

    def test_malformed_key_is_not_leaked(self):
        # http.client puts a bad header value into its error message.
        with self.assertRaises(DictateError) as e:
            post("https://127.0.0.1:1/x", b"", "application/json", "secret\nkey", 1)
        self.assertNotIn("secret", str(e.exception))


if __name__ == "__main__":
    unittest.main()
