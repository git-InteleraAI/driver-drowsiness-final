"""
File: audio_service.py

Purpose:
    Handle digital alarm service.

    Local machine:
        Plays alarm using pygame.

    Server deployment:
        Runs safely without physical audio device.
        Browser handles final alert sound.
"""

import os
import sys

import numpy as np
import pygame


class DigitalAlarmService:

    def __init__(self, frequency=2500, duration_sec=0.5):

        self.is_playing = False
        self.browser_alert = False
        self.audio_available = False

        self.beep_sound = None
        self.alarm_sound = None

        try:

            pygame.mixer.init(

                frequency=44100,

                size=-16,

                channels=2,

                buffer=512

            )

            sample_rate = 44100

            t = np.linspace(

                0,

                duration_sec,

                int(sample_rate * duration_sec),

                False

            )

            tone = np.sin(

                frequency * t * 2 * np.pi

            )

            audio_array = np.int16(

                tone * 32767

            )

            stereo_array = np.column_stack(

                (
                    audio_array,
                    audio_array
                )

            )

            self.beep_sound = pygame.sndarray.make_sound(

                stereo_array

            )

            self.audio_available = True

            print(
                "Server audio alarm enabled."
            )

            # Prefer a dedicated alarm file if one is bundled,
            # otherwise fall back to the generated tone above.
            self._load_alarm()

        except Exception as e:

            print(
                "WARNING: Audio device unavailable."
            )

            print(
                "Browser alert mode enabled."
            )

            print(
                "Audio Error:",
                e
            )

            self.browser_alert = True
            self.beep_sound = None
            self.alarm_sound = None
            self.audio_available = False

    def _load_alarm(self):

        """
        Load alarm sound file if available.
        """

        try:

            sound_path = os.path.join(

                os.path.dirname(__file__),

                "../assets/alarm.wav"

            )

            sound_path = os.path.abspath(
                sound_path
            )

            if os.path.exists(sound_path):

                self.alarm_sound = pygame.mixer.Sound(
                    sound_path
                )

                print(
                    "Alarm sound loaded."
                )

            else:

                print(
                    "Alarm file not found. Using generated tone."
                )

                self.alarm_sound = self.beep_sound

        except Exception as e:

            print(
                "Alarm loading failed:",
                e
            )

            self.alarm_sound = self.beep_sound

    def play_alarm(self):

        """
        Play alarm.

        On EC2:
            This will silently skip.
        """

        if not self.audio_available:

            return False

        try:

            if self.alarm_sound:

                self.alarm_sound.play()

                return True

        except Exception as e:

            print(
                "Alarm playback error:",
                e
            )

        return False

    def stop_alarm(self):

        if not self.audio_available:

            return

        try:

            pygame.mixer.stop()

        except Exception as e:

            print(
                "Alarm stop error:",
                e
            )

    def is_available(self):

        return self.audio_available
