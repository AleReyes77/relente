"""Compone la música del video: un colchón cálido, campanas y lluvia lejana.

    python3 scripts/video/musica.py data/video/musica.wav

Todo es síntesis, sin muestras ajenas. Los ecos dan la vuelta al final, así que
el audio se repite sin que se note el corte.
"""
import sys
import wave

import numpy as np

RATE = 44100
BEAT = 60 / 72
BEATS = 30
N = int(round(BEAT * BEATS * RATE))
rng = np.random.default_rng(7)
mix = np.zeros((N, 2))


def hz(note: float) -> float:
    return 440 * 2 ** ((note - 69) / 12)


def add(sound: np.ndarray, start: float, pan: float = 0.0) -> None:
    """Suma un sonido; lo que pasa del final reaparece al principio."""
    at = (int(start * RATE) + np.arange(len(sound))) % N
    np.add.at(mix[:, 0], at, sound * np.cos((pan + 1) * np.pi / 4))
    np.add.at(mix[:, 1], at, sound * np.sin((pan + 1) * np.pi / 4))


# Acordes: (pulso inicial, pulsos, notas). Los cambios caen sobre los cortes.
CHORDS = [
    (0, 8, (45, 57, 60, 64, 71)),
    (8, 7, (41, 57, 60, 64, 67)),
    (15, 6, (48, 55, 59, 64, 67)),
    (21, 9, (43, 55, 59, 62, 69)),
]
for beat, length, notes in CHORDS:
    seconds = length * BEAT + 2.4
    t = np.arange(int(seconds * RATE)) / RATE
    envelope = np.clip(t / 1.8, 0, 1) ** 1.5 * np.clip((seconds - t) / 2.4, 0, 1) ** 1.5
    for i, note in enumerate(notes):
        for detune, pan in ((-0.06, -0.6), (0.05, 0.6)):
            f = hz(note + detune)
            sway = 1 + 0.12 * np.sin(2 * np.pi * (0.13 + 0.03 * i) * t + i)
            tone = sum(np.sin(2 * np.pi * f * h * t + rng.random() * 6.28) / h**2.1 for h in range(1, 6))
            add(tone * envelope * sway * (0.075 if i else 0.12), beat * BEAT, pan)

# Campanas de vidrio: pocas, sobre el acorde que suena.
BELLS = [(0, 76), (2.5, 83), (4, 79), (6, 88), (8, 84), (10.5, 76), (12, 79), (15, 83), (16.5, 86), (18, 79), (19.5, 88), (21, 81), (23.5, 86), (25, 83), (27, 79), (28.5, 74)]
t = np.arange(int(3.2 * RATE)) / RATE
for i, (beat, note) in enumerate(BELLS):
    f = hz(note)
    tone = np.sin(2 * np.pi * f * t) * np.exp(-t * 1.9) + 0.32 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 5) + 0.12 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t * 11)
    add(tone * np.clip(t / 0.006, 0, 1) * 0.085, beat * BEAT, 0.7 * np.sin(i * 2.1))

# Gotas sueltas: un tono que sube muy rápido.
t = np.arange(int(0.09 * RATE)) / RATE
for _ in range(34):
    f = rng.uniform(900, 2400)
    drop = np.sin(2 * np.pi * (f * t + f * 5 * t**2)) * np.exp(-t * 55)
    add(drop * rng.uniform(0.01, 0.045), rng.uniform(0, N / RATE), rng.uniform(-0.9, 0.9))

# Lluvia: ruido filtrado en frecuencia, que ya nace circular.
freqs = np.fft.rfftfreq(N, 1 / RATE)
for channel in range(2):
    noise = np.fft.rfft(rng.normal(size=N))
    shape = np.exp(-((np.log2(np.maximum(freqs, 20) / 1900) / 1.7) ** 2))
    rain = np.fft.irfft(noise * shape, N)
    swell = 0.7 + 0.3 * np.sin(2 * np.pi * np.arange(N) / N - 0.6 + channel)
    mix[:, channel] += rain / np.abs(rain).max() * 0.055 * swell

# Sala: convolución circular con una cola de ruido que se apaga.
tail_t = np.arange(int(3.4 * RATE)) / RATE
for channel in range(2):
    tail = rng.normal(size=len(tail_t)) * np.exp(-tail_t * 1.9)
    spectrum = np.fft.rfft(tail, N) * np.exp(-freqs / 3800)
    wet = np.fft.irfft(np.fft.rfft(mix[:, channel]) * spectrum, N)
    mix[:, channel] = mix[:, channel] * 0.72 + wet / np.abs(wet).max() * np.abs(mix[:, channel]).max() * 0.55

mix = np.tanh(mix / np.abs(mix).max() * 1.15) * 0.8
with wave.open(sys.argv[1], "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes((mix * 32767).astype("<i2").tobytes())
print(f"{N / RATE:.2f} s")
