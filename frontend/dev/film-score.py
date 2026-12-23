"""Composes and mixes the film's soundtrack from scratch (numpy only, no samples) and writes a WAV.

    python frontend/dev/film-score.py out.wav

The cut and the music share one 120 bpm grid; see film.js for the picture side. All times are film seconds.

How it is built to land:
- Every big moment is one hit made of five layers (click, punch, sub, brass, air), and a short silence comes first.
- The low sounds carry overtones, so they are still there on a phone or a laptop.
- What moves on screen makes a sound, and the sound peaks when the movement lands.
- The drums change with the chapter, so the drop, "Good.", the college and the ending have somewhere to go.
- The student is a piano. It starts a tune of three notes and never gets to the third, sinks as the marks slip, and
  is alone at "Low.". "What if someone knew" gives it the third note, and the ending plays the tune in full.
- Strings and a choir only join when somebody helps.
- One sound leads at a time (CAST). Three of a kind blur into a crowd, so the rest steps back or stays out.
- Everything that is struck sits on one grid of sixteenths (on_grid); nothing is scattered or flammed.
- The fall is quiet: a few soft notes stepping down, no drums and no build-up. "Low." is one low piano chord.
- A question thins the music out (bed); it never stops dead.
- Only the big moments get a riser; a scene that asks a question gets a piano and nothing else.
"""

import inspect
import math
import sys
import wave

import numpy as np

SR = 44100
LENGTH = 112.0
N = int(SR * LENGTH)
rng = np.random.default_rng(11)
BUSES = ("drums", "bass", "music", "fx", "hits")
dry = {name: np.zeros((N, 2)) for name in BUSES}
room = {name: np.zeros((N, 2)) for name in BUSES}  # sent to the short reverb
hall = np.zeros((N, 2))  # sent to the long one
echo = np.zeros((N, 2))  # sent to the ping-pong delay


def hz(note):
    return 440.0 * 2 ** ((note - 69) / 12)


PLAYED = set()


def on_grid(play):
    """Snaps an instrument to sixteenths (0.125 s). Two strokes a few hundredths apart sound like a mistake, so a
    stroke is either exactly together with another one or a full sixteenth away, and never doubled."""
    names = list(inspect.signature(play).parameters)

    def snapped(*args, **options):
        given = dict(zip(names, args)) | options
        given["at"] = round(given["at"] * 8) / 8
        key = (play.__name__, given["at"], given.get("note"))
        if key not in PLAYED:
            PLAYED.add(key)
            play(**given)

    return snapped


def slots(start, end):
    """The sixteenths from start up to end."""
    return [i / 8 for i in range(math.ceil(start * 8 - 0.01), math.ceil(end * 8 - 0.01))]


# Who plays when: how much of each instrument a scene keeps. What is not named plays in full.
CAST = [
    (0, 6, {"pad": 0.6}),  # leads: the heartbeat, then the piano
    (6, 12, {"sparkle": 0.4, "pad": 0.8}),  # bells
    (12, 19.5, {"pad": 0.6}),  # the falling tune
    (19.5, 26, {"pad": 0.5}),  # the clock
    (26, 28, {}),
    (28, 32, {"bell": 0, "clock": 0.7}),  # piano
    (32, 34, {"pad": 0.4, "hat": 0}),  # the logo
    (34, 38, {"pad": 0, "strings": 0, "whoosh": 0.45, "hat": 0.7}),  # the stabs
    (38, 40, {"title": 0.5}),  # piano
    (40, 45, {"pad": 0.45, "tick": 0, "arp": 0, "hat": 0.7}),  # the race
    (45, 49, {"pad": 0.7, "arp": 0, "hat": 0.6}),  # the four bells
    (49, 52, {"pad": 0, "clap": 0, "arp": 0, "tick": 0, "bell": 0, "hat": 0.7}),  # the number
    (52, 54, {"pad": 0.5, "hat": 0}),  # piano
    (54, 59.6, {"pad": 0.6, "tick": 0, "arp": 0.4, "hat": 0.7}),  # four notes for four bars
    (59.6, 61, {}),
    (61, 69, {"pad": 0, "arp": 0.45, "tom": 0, "whoosh": 0.6}),  # the bell of each step, the strings behind it
    (69, 71, {"pad": 0, "arp": 0, "bell": 0, "strings": 0.6, "hat": 0, "clap": 0}),  # the choir
    (71, 81, {"pad": 0.6, "arp": 0.5, "tick": 0, "title": 0.7, "beam": 0, "hat": 0.7}),  # the scan, then six bells
    (81, 89, {"pad": 0, "arp": 0, "sparkle": 0.25, "beam": 0, "title": 0.7, "hat": 0.6, "clap": 0}),  # the strings
    (89, 91, {"bell": 0, "title": 0.5}),  # piano
    (91, 99, {"pad": 0, "arp": 0, "whoosh": 0.6, "hat": 0.6}),  # the four doors
    (99, 107, {"pad": 0, "arp": 0, "bell": 0, "strings": 0.7, "choir": 0.7, "title": 0, "hat": 0.6, "tom": 0}),  # the tune
    (107, 113, {"bell": 0, "lead": 0, "pad": 0.5, "strings": 0.6}),  # piano
]


def part_of(who, at):
    for start, end, cast in CAST:
        if start <= at + 0.02 < end:
            return cast.get(who, 1)
    return 1


def put(sound, at, gain=1.0, pan=0.0, bus="music", send=0.0, far=0.0, repeat=0.0):
    i = int(at * SR)
    if i >= N:
        return
    sound = sound[: N - i].copy()
    for edge_, ramp in ((slice(0, 32), np.linspace(0, 1, 32)), (slice(-400, None), np.linspace(1, 0, 400))):
        ramp = ramp[: len(sound[edge_])]  # nothing starts or stops on a step: a step is a click
        sound[edge_] *= ramp[:, None] if sound.ndim == 2 else ramp
    if sound.ndim == 1:
        angle = (np.clip(pan, -1, 1) + 1) * np.pi / 4
        sound = np.stack([sound * np.cos(angle), sound * np.sin(angle)], 1) * 1.2
    part = slice(i, i + len(sound))
    dry[bus][part] += sound * gain
    if send:
        room[bus][part] += sound * gain * send
    if far:
        hall[part] += sound * gain * far
    if repeat:
        echo[part] += sound * gain * repeat


def t_of(length):
    return np.arange(int(length * SR)) / SR


def fast_size(n):
    """Room for the filter to ring out, so the end of a sound does not wrap round to its start."""
    power = 1 << int(np.ceil(np.log2(n + 2048)))
    return power * 3 // 4 if power * 3 // 4 >= n + 2048 else power


def lowpass(x, cutoff):
    size = fast_size(len(x))
    f = np.fft.rfftfreq(size, 1 / SR)
    shape = 1 / np.sqrt(1 + (f / cutoff) ** 6)
    return np.fft.irfft(np.fft.rfft(x, size, axis=0) * (shape[:, None] if x.ndim == 2 else shape), size, axis=0)[: len(x)]


def highpass(x, cutoff):
    return x - lowpass(x, cutoff)


def saw(f, t, phase=0.0, top=9000):
    x = np.zeros_like(t)
    for k in range(1, int(min(40, top / f)) + 1):
        x += np.sin(2 * np.pi * f * k * t + phase * k) / k
    return x * 0.55


def fades(t, attack, release):
    length = t[-1]
    return np.clip(t / attack, 0, 1) * np.clip((length - t) / release, 0, 1)


def glide(f):
    """A sine whose frequency follows the array f."""
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


# ---------------------------------------------------------------- noise that can move
CENTRES = 90 * 2.0 ** np.arange(0, 7.6, 0.75)
BANK = []
for centre in CENTRES:
    band = lowpass(highpass(rng.standard_normal((SR * 9, 2)), centre * 0.74), centre * 1.35)
    BANK.append(band / band.std())


def moving_noise(centre, width=0.75):
    """Stereo noise whose pitch follows the array centre (Hz)."""
    out = np.zeros((len(centre), 2))
    start = rng.integers(0, SR * 9 - len(centre))
    for f, band in zip(CENTRES, BANK, strict=True):
        weight = np.exp(-((np.log2(centre / f) / width) ** 2))
        if weight.max() > 0.01:
            out += band[start : start + len(centre)] * weight[:, None]
    return out * 0.5


def panned(x, pan):
    """Moves a stereo sound from side to side; pan is an array or a number in -1..1."""
    angle = (np.clip(pan, -1, 1) + 1) * np.pi / 4
    mid = x.mean(1)
    side = (x[:, 0] - x[:, 1]) * 0.35
    return np.stack([mid * np.cos(angle) + side, mid * np.sin(angle) - side], 1) * 1.6


def whoosh(peak, gain, length=0.6, low=350, high=2600, pan=(-0.5, 0.5), at=0.62, far=0.15):
    """Something passes: it is loudest at the film second `peak`."""
    gain *= part_of("whoosh", peak)
    t = t_of(length)
    x = t / length
    shape = np.where(x < at, (x / at) ** 2.6, ((1 - x) / (1 - at)) ** 1.8)
    centre = low * (high / low) ** np.where(x < at, x / at, 1 - 0.55 * (x - at) / (1 - at))
    sound = panned(moving_noise(centre) * shape[:, None], pan[0] + (pan[1] - pan[0]) * x)
    put(sound, max(0, peak - at * length), gain, bus="fx", send=0.2, far=far)


def riser(start, end, gain, note=57, steps=12):
    """Tension: air and a rising chord. It stops dead at `end`; the silence after it does the work."""
    length = end - start
    t = t_of(length)
    x = t / length
    shape = x ** 2.2 * np.clip((length - t) / 0.012, 0, 1)
    pulse = 1 - 0.45 * x * (0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(4 + 12 * x) / SR))
    air = moving_noise(300 * (5200 / 300) ** x, 0.9) * (shape * pulse)[:, None]
    put(air, start, gain * 0.115, bus="fx", send=0.3)
    bend = 2 ** (steps * x ** 1.5 / 12)
    for i, extra in enumerate((0, 0.08, 7, 12.06)):
        tone = sum(glide(hz(note + extra) * bend * k) / k for k in (1, 2, 3, 4))
        put(tone * shape * pulse, start, gain * 0.036, (-1) ** i * 0.6, "fx", 0.4)


def swell(end, length, notes, gain):
    """A chord played backwards: it breathes in and stops at `end`."""
    t = t_of(length)
    shape = np.exp(-(length - t) * 4.2 / length) * np.clip((length - t) / 0.01, 0, 1)
    out = np.zeros((len(t), 2))
    for note in notes:
        for cents, side in ((-8, 0), (8, 1)):
            out[:, side] += saw(hz(note + cents / 100), t, rng.random() * 6, 5000)
    put(lowpass(out, 3200) * shape[:, None], end - length, gain, bus="fx", send=0.3)


# ---------------------------------------------------------------- the big hits
HITS = []  # (time, how far the music steps back)


def hit(at, gain, root, chord, dark=False, sub=1.0, brass=1.0, air=1.0, length=3.4):
    """One hit, five layers. root is a low note (24 to 36); chord is what the brass plays."""
    HITS.append((at, min(0.75, 0.6 * gain)))
    t = t_of(length)
    # 1. click: the edge the ear uses to place the hit
    click = moving_noise(3400 * np.exp(-t[: SR // 5] * 9) + 500, 1.3) * np.exp(-t[: SR // 5] * 55)[:, None]
    put(click, at, gain * 0.8, bus="hits", send=0.25)
    # 2. punch: the chest, driven so it has overtones
    punch = np.tanh(3.2 * glide(58 + 150 * np.exp(-t * 24)) * np.exp(-t * 6.5))
    put(lowpass(punch, 2400), at, gain * 0.5, bus="hits")
    # 3. sub: falls onto the root and stays
    fall = np.tanh(1.7 * glide(hz(root) * (1 + 0.9 * np.exp(-t * 5))) * np.exp(-t * 1.5) * np.clip(t / 0.004, 0, 1))
    put(fall, at, gain * 0.5 * sub, bus="hits")
    # 4. brass: a driven low chord, the part a small speaker can play
    horn = np.zeros((len(t), 2))
    bend = -0.9 * np.clip(t / length, 0, 1) if dark else np.zeros_like(t)
    for note in chord:
        for cents, side in ((-11, 0), (9, 1), (-3, 1), (4, 0)):
            f = hz(note + cents / 100 + bend)
            phase = 2 * np.pi * np.cumsum(f) / SR + rng.random() * 6
            horn[:, side] += sum(np.sin(phase * k) / k for k in range(1, int(min(16, 6500 / hz(note))) + 1))
    horn *= 0.9 / np.abs(horn).max()
    opened, closed = lowpass(horn, 2300 if dark else 4200), lowpass(horn, 600)
    open_for = np.exp(-t * (1.5 if dark else 2.2))[:, None]
    horn = np.tanh(3.0 * (opened * open_for + closed * (1 - open_for)))
    horn *= (np.clip(t / 0.018, 0, 1) * np.exp(-t * 1.25) * fades(t, 0.001, 0.4))[:, None]
    put(horn, at, gain * 0.62 * brass, bus="hits", send=0.2, far=0.4)
    # 5. air: the size of the room
    wash = moving_noise((1500 if dark else 4200) * np.exp(-t * 0.8) + 300, 1.4) * np.exp(-t * 2.4)[:, None]
    put(wash, at, gain * 0.2 * air, bus="hits", far=0.9)


@on_grid
def crash(at, gain):
    t = t_of(2.6)
    put(highpass(moving_noise(7600 - 1200 * t, 1.1), 2500) * np.exp(-t * 2.1)[:, None], at, gain * 0.2, bus="drums", send=0.3)


# ---------------------------------------------------------------- instruments
def pad(notes, at, length, gain, cutoff=1400, attack=0.6, release=0.8):
    gain *= part_of("pad", at)
    if not gain:
        return
    t = t_of(length)
    out = np.zeros((len(t), 2))
    for note in notes:
        for cents, side in ((-11, 0), (9, 1), (-3, 0), (4, 1)):
            out[:, side] += saw(hz(note + cents / 100), t, rng.random() * 6, cutoff * 4)
    put(lowpass(out, cutoff) * fades(t, attack, release)[:, None], at, gain, send=0.35, far=0.15)


@on_grid
def pluck(note, at, gain, pan=0.0, length=0.9, bright=5.0, bus="music"):
    t = t_of(length)
    f = hz(note)
    x = sum(np.sin(2 * np.pi * f * k * t) * np.exp(-t * (bright + 3.2 * k)) / k for k in range(1, 7))
    put(x * np.clip(t / 0.003, 0, 1), at, gain, pan, bus, 0.35, repeat=0.3)


def arp(note, at, gain, pan=0.0, length=0.9, bright=5.0):
    """The running notes of the bed, as opposed to a figure that follows the picture."""
    if part_of("arp", at):
        pluck(note, at, gain * part_of("arp", at), pan, length, bright)


@on_grid
def bell(note, at, gain, pan=0.0):
    gain *= part_of("bell", at)
    if not gain:
        return
    t = t_of(2.6)
    f = hz(note)
    x = np.sin(2 * np.pi * f * t + 1.6 * np.sin(2 * np.pi * f * 3.5 * t) * np.exp(-t * 5)) * np.exp(-t * 2.4)
    put(x, at, gain, pan, send=0.3, far=0.5, repeat=0.25)


def lead(note, at, length, gain):
    """The voice that answers the question."""
    gain *= part_of("lead", at)
    if not gain:
        return
    t = t_of(length + 0.35)
    f = hz(note) * (1 + 0.004 * np.sin(2 * np.pi * 5.2 * t) * np.clip((t - 0.2) / 0.3, 0, 1))
    left, right = (sum(glide(f * k * d) / k ** 1.3 for k in range(1, 8)) for d in (0.9965, 1.0035))
    out = np.stack([left, right], 1) * (np.clip(t / 0.02, 0, 1) * np.clip((t[-1] - t) / 0.35, 0, 1))[:, None]
    put(out, at, gain, send=0.3, far=0.35, repeat=0.35)


@on_grid
def bass(note, at, length, gain):
    t = t_of(length)
    f = hz(note)
    x = np.tanh(1.6 * (lowpass(saw(f, t), 420) + 0.8 * np.sin(2 * np.pi * f * t)))
    grit = highpass(lowpass(np.tanh(5 * x), 1500), 180)  # the overtones a small speaker needs
    put((x + 0.42 * grit) * fades(t, 0.006, 0.05), at, gain, bus="bass")


@on_grid
def kick(at, gain=1.0):
    t = t_of(0.42)
    body = np.tanh(2.1 * glide(47 + 150 * np.exp(-t * 36)) * np.exp(-t * 8.5))
    knock = glide(180 + 260 * np.exp(-t * 60)) * np.exp(-t * 42)
    tick = highpass(rng.standard_normal(len(t)), 2500) * np.exp(-t * 260)
    put(body + 0.34 * knock + 0.12 * tick, at, gain * 0.62, bus="drums")


@on_grid
def clap(at, gain):
    gain *= part_of("clap", at)
    if not gain:
        return
    t = t_of(0.4)
    shape = 0.6 * np.exp(-t * 90) + 0.6 * np.exp(-t * 17)  # one stroke, not the usual three
    x = moving_noise(np.full(len(t), 1900.0), 1.25) * shape[:, None]
    snap = glide(190 + 90 * np.exp(-t * 40)) * np.exp(-t * 24)
    put(x, at, gain * 0.17, bus="drums", send=0.4)
    put(snap, at, gain * 0.2, bus="drums", send=0.15)


@on_grid
def hat(at, gain, pan, decay=42):
    gain *= part_of("hat", at)
    if not gain:
        return
    t = t_of(0.2)
    x = highpass(rng.standard_normal(len(t)), 7000) * np.exp(-t * decay)
    put(x, at, gain * rng.uniform(0.9, 1.05), pan, "drums", 0.06)


@on_grid
def tom(note, at, gain, pan=0.0):
    gain *= part_of("tom", at)
    if not gain:
        return
    t = t_of(0.7)
    x = np.tanh(2.0 * glide(hz(note) * (1 + 0.7 * np.exp(-t * 22))) * np.exp(-t * 6.5))
    put(x, at, gain * 0.42, pan, "drums", 0.3)
    put(moving_noise(np.full(SR // 8, 1400.0)) * np.exp(-t[: SR // 8] * 60)[:, None], at, gain * 0.14, bus="drums")


@on_grid
def heart(at, gain):
    for delay, g, f0 in ((0, 1, 52), (0.25, 0.62, 47)):
        t = t_of(0.5)
        x = np.tanh(2.4 * glide(f0 + 44 * np.exp(-t * 26)) * np.exp(-t * 10))
        thud = glide(118 + 90 * np.exp(-t * 34)) * np.exp(-t * 20)
        put(x + 0.55 * thud, at + delay, gain * g * 0.62, bus="hits", send=0.3)


# ---------------------------------------------------------------- modelled instruments
@on_grid
def piano(note, at, gain, pan=0.0, touch=0.35, cents=0.0, sag=0.0, length=4.0, bus="music", fade_in=0.0):
    """A felt piano: stiff strings, three to a note, and the soft thump of the hammer. touch 0..1 is how hard."""
    t = t_of(length)
    f = hz(note + cents / 100)
    bend = 2 ** (-sag * np.clip(t / 1.6, 0, 1) ** 1.3 / 1200)
    out = np.zeros((len(t), 2))
    for k in range(1, 15):
        fk = k * f * np.sqrt(1 + 0.00038 * k * k)
        if fk > 9000:
            break
        level = np.exp(-(k - 1) * (0.78 - 0.45 * touch)) * abs(np.sin(np.pi * k * 0.12)) / np.sin(np.pi * 0.12)
        slow = (0.42 + 0.16 * k) * (f / 262) ** 0.6
        fade = 0.72 * np.exp(-t * slow * 3.2) + 0.28 * np.exp(-t * slow * 0.7)
        for c, left in ((-0.7, 0.62), (0.1, 0.5), (0.8, 0.38)):
            phase = 2 * np.pi * np.cumsum(fk * 2 ** (c / 1200) * bend) / SR
            wave_ = np.sin(phase + rng.random() * 0.5) * fade * level / 3
            out[:, 0] += wave_ * left * 2
            out[:, 1] += wave_ * (1 - left) * 2
    out *= np.clip(t / (0.007 - 0.004 * touch), 0, 1)[:, None]
    m = SR // 6
    thump = lowpass(rng.standard_normal(m), 620) * np.exp(-t[:m] * 48) * 0.9
    out[:m] += thump[:, None] * (0.5 + touch)
    if fade_in:  # no hammer at all
        out *= np.sin(np.clip(t / fade_in, 0, 1) * np.pi / 2)[:, None] ** 2
    out *= np.clip((length - t) / 0.4, 0, 1)[:, None]
    put(out * [1 - 0.5 * max(0, pan), 1 + 0.5 * min(0, pan)], at, gain * 0.36, bus=bus, send=0.2, far=0.25)


def edge(f):
    """A clean sawtooth that follows the frequency array f (the corners are rounded, so it does not alias)."""
    step = f / SR
    p = (rng.random() + np.cumsum(step)) % 1
    x = 2 * p - 1
    a, b = p < step, p > 1 - step
    x[a] -= 2 * p[a] / step[a] - (p[a] / step[a]) ** 2 - 1
    x[b] -= ((p[b] - 1) / step[b]) ** 2 + 2 * (p[b] - 1) / step[b] + 1
    return x


def shaped(x, peaks, floor=0.0, top=9000):
    """Resonances of a body or a mouth: peaks are (Hz, width in octaves, gain)."""
    size = fast_size(len(x))
    f = np.maximum(np.fft.rfftfreq(size, 1 / SR), 1)
    curve = floor + sum(g * np.exp(-((np.log2(f / c) / w) ** 2)) for c, w, g in peaks)
    curve = curve / np.sqrt(1 + (f / top) ** 6)
    return np.fft.irfft(np.fft.rfft(x, size, axis=0) * curve[:, None], size, axis=0)[: len(x)]


def players(notes, length, count, depth, scatter):
    """count people on every note, each a little off in pitch, vibrato and place."""
    t = t_of(length)
    out = np.zeros((len(t), 2))
    for note in notes:
        for i in range(count):
            wobble = np.sin(2 * np.pi * rng.uniform(4.7, 6.1) * t + rng.random() * 6) * depth * np.clip((t - 0.15) / 0.5, 0, 1)
            drift = np.sin(2 * np.pi * rng.uniform(0.15, 0.5) * t + rng.random() * 6) * 3
            voice = edge(hz(note) * 2 ** ((rng.normal(0, scatter) + wobble + drift) / 1200))
            voice *= 0.85 + 0.15 * np.sin(2 * np.pi * rng.uniform(0.3, 0.9) * t + rng.random() * 6)
            place = (i + 0.5) / count
            out[:, 0] += voice * np.cos(place * np.pi / 2)
            out[:, 1] += voice * np.sin(place * np.pi / 2)
    return out / np.sqrt(count * max(1, len(notes)))


def level_line(t, points):
    return np.interp(t / t[-1], *zip(*points, strict=True))[:, None]


def strings(notes, at, length, gain, line=((0, 0), (0.12, 1), (0.9, 1), (1, 0)), bright=3800):
    gain *= part_of("strings", at)
    if not gain:
        return
    t = t_of(length)
    x = players(notes, length, 6, 11, 6)
    x += 0.12 * moving_noise(np.full(len(t), 2600.0))[: len(t)] if length < 8 else 0
    x = shaped(x, [(290, 0.5, 0.9), (520, 0.6, 0.8), (1150, 0.8, 0.7), (2500, 0.7, 0.5)], 0.25, bright)
    put(x * level_line(t, line), at, gain, send=0.3, far=0.4)


def choir(notes, at, length, gain, line=((0, 0), (0.1, 1), (0.85, 1), (1, 0)), mouth="ah"):
    gain *= part_of("choir", at)
    t = t_of(length)
    x = players(notes, length, 7, 18, 9)
    peaks = [(720, 0.32, 1), (1180, 0.25, 0.6), (2750, 0.22, 0.28), (3500, 0.2, 0.16)] if mouth == "ah" else [(340, 0.4, 1), (820, 0.28, 0.35), (2600, 0.2, 0.05)]
    put(shaped(x, peaks, 0.02) * level_line(t, line) * 1.6, at, gain, send=0.3, far=0.7)


@on_grid
def taiko(at, gain, pan=0.0, size=1.0):
    """A big skin: a few modes that ring at their own speeds, and the stick."""
    t = t_of(1.5)
    f = 66 / size * (1 + 0.42 * np.exp(-t * 26))
    skin = sum(g * glide(f * m) * np.exp(-t * d) for m, g, d in ((1, 1, 4.2), (1.59, 0.55, 7), (2.14, 0.4, 9), (2.65, 0.28, 12), (3.6, 0.2, 17)))
    n = SR // 6
    stick = moving_noise(2100 * np.exp(-t[:n] * 20) + 350, 1.0) * np.exp(-t[:n] * 60)[:, None]
    put(highpass(np.tanh(1.9 * skin), 78), at, gain * 0.34, pan, "drums", 0.25, far=0.3)
    put(panned(stick, pan), at, gain * 0.3, bus="drums", send=0.3, far=0.2)


# ---------------------------------------------------------------- small sounds for what moves
@on_grid
def tick(at, gain, pitch=2400.0, pan=0.0, decay=130):
    gain *= part_of("tick", at)
    if not gain:
        return
    t = t_of(0.07)
    x = np.sin(2 * np.pi * pitch * t) * np.exp(-t * decay) + 0.4 * highpass(rng.standard_normal(len(t)), 3000) * np.exp(-t * 320)
    put(x, at, gain, pan, "fx", 0.25)


@on_grid
def clock(at, gain, high):
    gain *= part_of("clock", at)
    if not gain:
        return
    t = t_of(0.12)
    pitch = 1750 if high else 1250
    x = (np.sin(2 * np.pi * pitch * t) + 0.5 * np.sin(2 * np.pi * pitch * 2.7 * t)) * np.exp(-t * 75)
    put(x, at, gain, 0.12 if high else -0.12, "fx", 0.5, far=0.2)


def cards(start, end, gain, pan=(-0.8, 0.8)):
    """Many small things settling into place, in time."""
    for at in slots(start, end):
        x = (at - start) / (end - start)
        t = t_of(0.06)
        x_ = moving_noise(np.full(len(t), rng.uniform(1800, 4200))) * np.exp(-t * 75)[:, None]
        put(panned(x_, pan[0] + (pan[1] - pan[0]) * x + rng.uniform(-0.2, 0.2)), at, gain * (1 if at % 0.25 == 0 else 0.6), bus="fx", send=0.25)


def sparkle(start, end, gain, notes, gather=False):
    """Tiny high notes, one for each sixteenth; with gather they close in on the middle."""
    for at in slots(start, end):
        x = (at - start) / (end - start)
        side = rng.uniform(-1, 1) * ((1 - x) if gather else 1)
        t = t_of(0.22)
        f = hz(notes[rng.integers(len(notes))] + 12 * rng.integers(0, 2))
        put(np.sin(2 * np.pi * f * t) * np.exp(-t * 26) * np.clip(t / 0.002, 0, 1), at, gain * rng.uniform(0.7, 1), side, "fx", 0.3, far=0.25)


def beam(start, end, gain, note):
    """The scan line, travelling from left to right."""
    gain *= part_of("beam", start)
    if not gain:
        return
    t = t_of(end - start)
    x = t / t[-1]
    shape = np.clip(t / 0.08, 0, 1) * np.clip((t[-1] - t) / 0.12, 0, 1)
    hum = sum(np.sin(2 * np.pi * hz(note) * k * t) / k for k in (1, 2, 3, 5)) * (0.75 + 0.25 * np.sin(2 * np.pi * 24 * t))
    both = np.stack([hum, hum], 1) * 0.35 + moving_noise(900 * 4 ** x, 0.6)
    put(panned(both * shape[:, None], -0.9 + 1.8 * x), start, gain, bus="fx", send=0.3)


def title(at, gain=1.0, side=-0.4, thud=True):
    """A line of type slides in and settles."""
    gain *= part_of("title", at)
    if not gain:
        return
    whoosh(at + 0.09, 0.075 * gain, 0.42, 500, 3000, (side, side * 0.3), 0.5)
    if not thud:
        return
    t = t_of(0.3)
    put(np.tanh(1.8 * glide(92 + 120 * np.exp(-t * 45)) * np.exp(-t * 17)), round(at * 8) / 8, 0.13 * gain, side * 0.3, "fx", 0.2)


def bed(start, end, root, chord):
    """Under a question the band plays on, softly: the music thins out, it does not stop."""
    pad(chord, start, end - start + 0.05, 0.036, 1400, 0.03, 0.08)
    for i, at in enumerate(slots(start, end)[::2]):
        bass(root, at, 0.2, 0.09)
        pluck(chord[(0, 2, 1, 3)[i % 4]] + 12, at, 0.04, 0.5 * (-1) ** i)
        hat(at + 0.125, 0.03, 0.4, 60)


# ================================================================ the film
# ---------------------------------------------------------------- one student (0 to 6)
for at in range(0, 6):
    heart(at, 0.8 if at else 1.0)
pad([45, 57, 64], 0.2, 6.0, 0.012, 600, 3.0, 0.8)
title(1, 0.5, 0)
piano(69, 1.5, 0.3)  # two notes of a tune
piano(76, 2.5, 0.24)
piano(69, 4.5, 0.26)  # it starts again
piano(76, 5.5, 0.2)  # and is lost in the crowd
whoosh(5.98, 0.24, 2.1, 160, 1900, (0, 0), 0.93, 0.3)  # the camera pulls back

# ---------------------------------------------------------------- everyone, looking fine (6 to 12)
hit(6, 0.42, 33, [45, 52, 57], brass=0.45, air=1.6)
pad([45, 57, 60, 64, 71], 6, 6.6, 0.036, 1500, 0.5, 1.4)
sparkle(6, 8.6, 0.03, [69, 72, 76, 79, 83])
for i, note in enumerate([76, 83, 81, 76, 84, 83, 79, 76, 81, 88, 83]):
    bell(note, 6.5 + i * 0.5, 0.06, (-1) ** i * 0.55)
title(9, 0.8)
whoosh(12.2, 0.06, 1.6, 200, 1500, (0.7, -0.2), 0.6)

# ---------------------------------------------------------------- it slips (12 to 19.5): felt more than heard
for bar, root in enumerate([45, 45, 41, 40]):
    at = 12 + bar * 2
    pad([root + 12, root + 19, root + 24, root + 27 if root != 40 else root + 28], at, 2.4, 0.03, 900 - 90 * bar, 0.3, 0.5)
for i in range(30):
    note = [69, 72, 76, 72, 71, 69, 64, 60][i % 8] - (0 if i < 12 else 2 if i < 20 else 5)
    pluck(note, 12 + i * 0.25, 0.055 - 0.0007 * i, 0.55 * (-1) ** i)
for i, at in enumerate((14, 15.75, 17.25)):  # each small setback is one soft note, lower than the last
    piano([76, 72, 69][i], at, 0.15, 0, 0.15)

# ---------------------------------------------------------------- nobody notices (19.5 to 26): the notes step down
pad([45, 52, 57, 60], 19.5, 7.0, 0.045, 800, 0.6, 1.0)
choir([57, 64], 20.5, 5.9, 0.035, ((0, 0), (0.6, 1), (1, 0)), "oh")
weeks = np.linspace(19.4, 26, 4000)
passed = np.floor(4 + 12 * (0.45 * (weeks - 19.4) / 6.6 + 0.55 * ((weeks - 19.4) / 6.6) ** 2))
for i, j in enumerate(np.flatnonzero(np.diff(passed))):  # a faint tick whenever the week on screen changes
    clock(weeks[j], 0.045 + 0.003 * i, i % 2 == 0)
for i, note in enumerate((72, 71, 69, 67, 65, 64)):
    piano(note, 20 + i, 0.14, 0.15 * (-1) ** i, 0.15)
pad([45, 57], 26.6, 2.6, 0.03, 700, 0.8, 0.8)  # keeps the room alive until the question
# "Low." One quiet chord, a warm low note under it, and a last one lower down. It rings into the question.
for note, g in ((45, 0.18), (52, 0.12), (57, 0.13), (60, 0.15)):
    piano(note, 26, g, 0, 0.1, length=2.9, bus="hits", fade_in=0.09)
t = t_of(2.8)
put(np.sin(2 * np.pi * hz(33) * t) * np.clip(t / 0.09, 0, 1) ** 2 * np.exp(-t * 1.0) * np.clip((2.8 - t) / 0.6, 0, 1), 26, 0.07, bus="hits")
piano(57, 27, 0.14, 0, 0.1, length=2.0, bus="hits", fade_in=0.05)

# ---------------------------------------------------------------- what if (28 to 32)
for i, note in enumerate([69, 76, 72]):  # in tune again, and there is the third note
    piano(note, 28.25 + i * 0.5, 0.42, 0.2 * (i - 1), 0.4)
    bell(note + 12, 28.25 + i * 0.5, 0.035, 0.35 * (i - 1))
piano(57, 29.25, 0.26)
strings([57, 64], 28.9, 2.7, 0.03, ((0, 0), (0.7, 1), (1, 0.8)), 2200)
CUT_DROP = 31.62
back = 16 - 12 * (lambda x: x * x * (3 - 2 * x))(np.linspace(0, 1, 2000))
for j in np.flatnonzero(np.diff(np.floor(back))):  # the weeks run backwards
    clock(30 + 1.8 * j / 2000, 0.13, j % 2 == 0)
riser(29.9, CUT_DROP, 1.5, 57, 12)
swell(CUT_DROP, 1.3, [57, 64, 69, 76], 0.06)

# ---------------------------------------------------------------- the drop and the eight signals (32 to 38)
hit(32, 1.2, 33, [45, 52, 57, 64], air=1.5)
crash(32, 1.1)
PROGRESSION = [(45, [57, 60, 64, 69]), (41, [57, 60, 65, 69]), (48, [55, 60, 64, 67]), (43, [55, 59, 62, 67])]
FULL = {32, 34, 36, 48, 50}  # bars that open up
for bar in range(14):
    root, chord = PROGRESSION[bar % 4]
    at = 32 + bar * 2
    if bar == 3:  # a question is on screen
        bed(38, 40, 43, chord)
        continue
    loud = 1.0 if at < 38 or 49 <= at < 52 else 0.62 if at < 45 else 0.8
    last = at == 58
    pad(chord, at, 1.6 if last else 2.05 if at != 48 else 0.8, 0.036 if at in FULL else 0.024, 3400 if at in FULL else 1500 + 60 * bar, 0.01, 0.06)
    for i in range(8):
        if not (last and i >= 6) and not (47.5 < at + i * 0.25 < 49):  # the floor goes before the number
            bass(root - 12 if root > 44 else root, at + i * 0.25, 0.2, 0.25 * loud)
    if at in (52, 54):
        for i, step in enumerate([0, 2, 3, 1, 2, 3, 2, 1]):
            piano(chord[step] + 12, at + i * 0.25, 0.15 if i % 4 else 0.22, 0.4 * (-1) ** i, 0.3, length=2.0)
    elif bar > 3 and at != 48:
        for i in range(8):
            arp(chord[[0, 2, 1, 3, 2, 3, 1, 2][i]] + 12, at + i * 0.25, 0.07, 0.6 * (-1) ** i)
for i in range(8):  # one stab for each signal
    root, chord = PROGRESSION[1 + i // 4]
    t = t_of(0.3)
    side = 0.45 * (-1) ** i
    stab = lowpass(sum(saw(hz(n + 12), t, n) for n in chord), 5600) * np.exp(-t * 8)
    put(np.tanh(stab), 34 + i * 0.5, 0.17, side, send=0.35, repeat=0.2)
    whoosh(34 + i * 0.5 + 0.03, 0.17, 0.3, 700, 4200, (-side * 1.8, side * 0.4), 0.4)

# ---------------------------------------------------------------- how it knows (38 to 54)
title(38, 0.9)
for i, note in enumerate([69, 76, 72]):
    piano(note, 38.25 + i * 0.5, 0.23, 0.3 * (i - 1))
title(40, 1.1)
for i in range(16):  # the race: the bars run
    pluck(64 + [0, 3, 5, 7, 8, 12, 15, 17][i % 8] + 12 * (i // 8), 40.3 + i * 0.125, 0.075, 0.8 * (-1) ** i, 0.4, 8)
for i in range(11):
    tick(40.35 + i * 0.09, 0.09, 1500 + 130 * i, -0.7 + 0.14 * i)
cards(41.375, 42.4, 0.2)  # and change places
hit(42.5, 0.5, 29, [53, 57, 60], sub=0.6)  # the winner
for i, note in enumerate([77, 81, 84]):
    bell(note, 42.5 + i * 0.125, 0.11, 0.4 * (i - 1))
title(45, 1.0)
sparkle(45, 46.6, 0.045, [69, 72, 76, 81], gather=True)  # the students fly to their places
whoosh(46.7, 0.17, 1.7, 250, 2400, (-0.6, 0.6), 0.55, 0.3)  # and the regions open
for i in range(4):  # the four outcomes finding their borders
    bell([69, 72, 76, 81][i], 46 + i * 0.375, 0.14, -0.6 + 0.4 * i)
riser(47.4, 48.8, 0.42, 53, 12)
hit(49, 1.25, 29, [41, 53, 60, 65], sub=0.9)  # 91.8%
crash(49, 0.7)
strings([60, 65, 69, 72], 49, 3.0, 0.055, ((0, 1), (0.3, 0.8), (1, 0)))
for i in range(7):  # the grid filling along its diagonals
    pluck([72, 74, 76, 79, 81, 84, 88][i], 49.375 + i * 0.125, 0.1, -0.6 + 0.2 * i, 0.5, 6)
    tick(49.4 + i * 0.09, 0.08, 1800 + 150 * i, -0.5 + 0.16 * i)
bell(88, 50.5, 0.1, 0.3)
title(52, 0.9)

# ---------------------------------------------------------------- the answer and its reasons (54 to 61)
for at in (54, 57):
    title(at, 1.1)
    for i in range(4):  # four bars, four notes
        tick(at + 0.45 + i * 0.09, 0.1, 1300 + 260 * i, -0.5 + 0.3 * i)
        pluck([69, 72, 76, 81][i], at + 0.5 + i * 0.125, 0.09, -0.5 + 0.3 * i, 0.6, 6)

# ---------------------------------------------------------------- one step at a time (61 to 69)
CUT_GOOD = 68.7
bed(59.5, 61, 45, [57, 60, 64, 69])
piano(69, 60, 0.34)  # two notes, and the first step is the third
piano(76, 60.5, 0.36)
piano(72, 61, 0.4, touch=0.6)
CLIMB = [(48, [60, 64, 67, 72]), (43, [59, 62, 67, 71]), (45, [60, 64, 69, 72]), (41, [60, 65, 69, 72])]
for bar in range(4):
    root, chord = CLIMB[bar]
    at = 61 + bar * 2
    size = 0.55 + 0.15 * bar
    pad(chord, at, min(2.05, CUT_GOOD - at), 0.017 + 0.007 * bar, 1100 + 900 * bar, 0.02, 0.05)
    for i in range(8):
        if at + i * 0.25 < CUT_GOOD - 0.1:
            bass(root - 12 if root > 44 else root, at + i * 0.25, 0.2, 0.24 * size)
            arp(chord[i % 4] + 12 + (12 if i >= 4 else 0), at + i * 0.25, 0.06 + 0.014 * bar, 0.6 * (-1) ** i)
    bell(chord[3] + 12, at, 0.17 + 0.02 * bar)  # the step lands
    bell(chord[2] + 24, at + 0.125, 0.08, 0.4)
    tom(36 + 2 * bar, at, 0.5 + 0.12 * bar)
    whoosh(at + 0.06, 0.13 + 0.02 * bar, 0.6, 400, 2400 + 500 * bar, (-0.6, 0.2), 0.5)
riser(66.2, CUT_GOOD, 1.2, 53, 12)
swell(CUT_GOOD, 1.2, [60, 65, 69, 72], 0.05)

# ---------------------------------------------------------------- "Good." (69 to 71)
hit(69, 1.15, 29, [41, 53, 60, 69], air=1.6)
crash(69, 1.2)

# ---------------------------------------------------------------- the teacher's ten seconds (71 to 81)
CUT_COLLEGE = 80.8
whoosh(71.25, 0.24, 0.9, 260, 2800, (0.7, -0.5), 0.45)
cards(71.25, 72.6, 0.2)  # sixty students take their seats
for bar, (root, chord) in enumerate([(43, [59, 62, 67, 71]), (45, [60, 64, 69, 72]), (41, [60, 65, 69, 72]), (48, [60, 64, 67, 72]), (43, [59, 62, 67, 74])]):
    at = 71 + bar * 2
    size = 0.72 if bar < 2 else 0.95
    pad(chord, at, min(2.05, CUT_COLLEGE - at), 0.02 + 0.003 * bar, 1700 + 250 * bar, 0.02, 0.05)
    for i in range(8):
        if at + i * 0.25 < CUT_COLLEGE - 0.1:
            bass(root - 12 if root > 44 else root, at + i * 0.25, 0.2, 0.23 * size)
    for i in range(16):
        if at + i * 0.125 < CUT_COLLEGE - 0.05:
            arp(chord[[0, 2, 3, 1][i % 4]] + 12 * (1 + (i % 3 == 0)), at + i * 0.125, 0.045, 0.75 * (-1) ** i, 0.4, 9)
for at in (73.5, 76, 78, 79.5):
    title(at, 1.1)
tom(41, 73.5, 0.6)  # the file drops in
beam(73.65, 75.2, 0.06, 57)
for i in range(12):  # the scan reading one column after another
    pluck(72 + [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26][i], 73.75 + i * 0.125, 0.075, -0.8 + i * 0.145, 0.5, 7)
for column in (2, 4, 5, 7, 7.3, 9):  # the six in trouble answer lower
    pluck(53, 73.76 + column * 0.114, 0.15, -0.8 + column * 0.145, 0.5, 6)
whoosh(76.43, 0.3, 0.95, 300, 3000, (0.9, -0.9), 0.5)  # everyone changes places
whoosh(77.05, 0.16, 0.6, 1800, 260, (0, 0), 0.3)  # the rest fall away
for i in range(6):  # six paths, four steps each
    bell([76, 79, 83, 84, 88, 91][i], 78 + i * 0.125, 0.12, -0.6 + 0.24 * i)
    for j in range(4):
        tick(78.04 + i * 0.125 + j * 0.07, 0.05, 1600 + 220 * j, -0.7 + 0.28 * i)
for i in range(4):  # steps being ticked off
    tick(79.6 + i * 0.25, 0.12, 1500 * 2 ** ([0, 4, 7, 12][i] / 12), -0.3 + 0.2 * i, 60)
riser(79.4, CUT_COLLEGE, 0.95, 55, 12)

# ---------------------------------------------------------------- the college (81 to 89), then the plans (89 to 99)
CUT_END = 98.72
hit(81, 1.05, 33, [45, 52, 57, 64], air=1.5)
crash(81, 1.0)
whoosh(81.75, 0.22, 2.1, 2600, 220, (0, 0), 0.35, 0.4)  # one class shrinks into ten thousand
sparkle(81.4, 83.3, 0.03, [69, 72, 76, 81])
MORE = [(45, [60, 64, 69, 76]), (41, [60, 65, 69, 77]), (48, [60, 64, 67, 76]), (43, [59, 62, 67, 74]),
        (45, [57, 60, 64, 71]), (41, [57, 60, 65, 72]), (48, [60, 64, 67, 72]), (43, [59, 62, 67, 74]), (43, [59, 62, 67, 79])]
for bar, (root, chord) in enumerate(MORE):
    at = 81 + bar * 2
    question = bar == 4
    if question:
        bed(89, 91, root, chord)
        for i, note in enumerate([69, 76, 72]):
            piano(note, at + 0.25 + i * 0.5, 0.29, 0.3 * (i - 1))
            bell(note + 12, at + 0.1 + i * 0.5, 0.05, 0.35 * (i - 1))
        continue
    pad(chord, at, min(2.05, CUT_END - at), 0.032, 2700, 0.02, 0.06)
    for i in range(8):
        if at + i * 0.25 < CUT_END - 0.1:
            bass(root - 12 if root > 44 else root, at + i * 0.25, 0.2, 0.25 if bar < 4 else 0.22)
            arp(chord[[0, 3, 1, 2][i % 4]] + 12, at + i * 0.25, 0.065, 0.65 * (-1) ** i)
title(83.5, 1.1)
beam(83.6, 85.3, 0.07, 57)
for i in range(14):  # ten thousand students, one sweep
    pluck(60 + [0, 2, 4, 7, 9][i % 5] + 12 * (i // 5), 83.625 + i * 0.125, 0.07, -0.9 + i * 0.13, 0.35, 9)
title(86, 1.1)
sparkle(86, 87.2, 0.04, [67, 71, 74, 79], gather=True)  # everyone gathers round a mentor
for i, note in enumerate([74, 79, 83]):
    bell(note, 87.25 + i * 0.125, 0.13, 0.4 * (i - 1))
title(89, 0.8)
for i, at in enumerate((91, 93, 95, 97)):  # four plans, four doors
    hit(at, 0.62 + 0.04 * i, [29, 36, 31, 31][i], [[41, 53, 57], [48, 55, 60], [43, 55, 59], [43, 55, 62]][i], sub=0.7, brass=0.9, length=2.2)
    whoosh(at + (0.28 if i == 0 else 0), 0.3, 0.75, 350, 3200, (0.9, -0.8), 0.55)
    bell([76, 79, 81, 84][i], at, 0.17)
riser(96.9, CUT_END, 1.25, 55, 12)
swell(CUT_END, 1.3, [59, 62, 67, 79], 0.05)

# ---------------------------------------------------------------- a different ending (99 to 107)
hit(99, 1.35, 31, [43, 55, 62, 67], air=1.6)
crash(99, 1.3)
crash(103, 0.8)
title(100, 0.7, 0.4)
whoosh(103.4, 0.2, 1.4, 250, 2600, (-0.8, 0.8), 0.6)
FINALE = [(41, [60, 65, 69, 72]), (43, [59, 62, 67, 74]), (45, [60, 64, 69, 76]), (48, [60, 64, 67, 76]), (41, [60, 65, 69, 77])]
for bar, (root, chord) in enumerate(FINALE):
    at = 69 + bar * 2 + (28 if bar else 0)  # the first bar belongs to "Good."
    length = 2.05 if bar < 4 else 1.95
    pad(chord, at, length, 0.036, 4400, 0.01, 0.08)
    pad([n + 12 for n in chord[1:]], at, length, 0.016, 5600, 0.01, 0.08)
    for i in range(8 if bar < 4 else 7):
        bass(root - 12 if root > 44 else root, at + i * 0.25, 0.2, 0.27)
        arp(chord[i % 4] + 12, at + i * 0.25, 0.08, 0.65 * (-1) ** i)
    if not bar:
        for i, step in enumerate([3, 2, 3]):
            bell(chord[step] + 12, at + [0, 0.75, 1.25][i], 0.13, 0.2 * (i - 1))
# "What if someone knew?" was asked on A, E, C. Now it is the tune, and it finds its way home.
TUNE = [[(67, 0, 0.45), (74, 0.5, 0.45), (71, 1.0, 0.9)], [(69, 0, 0.45), (76, 0.5, 0.45), (72, 1.0, 0.9)],
        [(72, 0, 0.45), (79, 0.5, 0.45), (76, 1.0, 0.9)], [(77, 0, 0.45), (76, 0.5, 0.45), (74, 1.0, 0.9)]]
for bar, phrase in enumerate(TUNE):
    for note, late, length in phrase:
        lead(note, 99 + bar * 2 + late, length, 0.1 + 0.008 * bar)
        bell(note + 12, 99 + bar * 2 + late, 0.09, 0.3)

# ---------------------------------------------------------------- back to one heartbeat (107 to 112)
hit(107, 0.62, 24, [48, 55, 60, 64], air=1.6, length=4.0)
pad([36, 48, 55, 60, 64, 71], 107, 4.9, 0.034, 1700, 0.05, 3.2)
lead(72, 107, 1.6, 0.05)
for i, note in enumerate([76, 79, 83, 88]):
    bell(note, 107 + i * 0.5, 0.1, 0.35 * (-1) ** i)
for at in (109, 110, 111):
    heart(at, 0.62)

# ---------------------------------------------------------------- people join in: strings, choir and big drums
strings([69, 76, 81], 32, 2.05, 0.055, ((0, 1), (0.5, 0.75), (1, 0.6)))
strings([69, 77], 34, 2.05, 0.04)
strings([67, 76], 36, 2.05, 0.045, ((0, 0), (0.1, 0.8), (0.95, 1), (1, 0)))
for bar, (_, chord) in enumerate(CLIMB):  # one more desk of players for every step
    strings(chord[: 1 + bar], 61 + bar * 2, min(2.1, CUT_GOOD - 61 - bar * 2), 0.035 + 0.012 * bar, ((0, 0.6), (0.5, 0.75), (0.96, 1), (1, 0)), 2400 + 700 * bar)
    taiko(61 + bar * 2, 0.55 + 0.15 * bar, 0, 1.1)
choir([60, 65, 69], 66.9, CUT_GOOD - 66.9, 0.07, ((0, 0), (1, 1)))
choir([53, 60, 65, 69, 72], 69, 2.6, 0.15, ((0, 0), (0.04, 1), (0.5, 0.75), (1, 0)))  # "Good."
strings([65, 69, 72, 77], 69, 2.3, 0.07, ((0, 0.7), (0.05, 1), (0.6, 0.7), (1, 0)))
for bar in range(4):  # the college
    chord = MORE[bar][1]
    strings([chord[0], chord[2], chord[3]], 81 + bar * 2, 2.1, 0.045 + 0.004 * bar)
choir([57, 64, 69, 76], 81, 3.0, 0.1, ((0, 0), (0.05, 1), (0.4, 0.6), (1, 0)))
choir([55, 62, 67, 74], 86, 2.9, 0.09, ((0, 0), (0.5, 0.8), (0.85, 1), (1, 0)))  # everyone has a mentor
for bar in range(4):
    chord = MORE[5 + bar][1]
    strings([n - 12 for n in chord[:2]] + chord[2:], 91 + bar * 2, min(2.05, CUT_END - 91 - bar * 2), 0.034 + 0.007 * bar, ((0, 0.9), (0.4, 0.5), (0.95, 1), (1, 0)))
RISE = [69, 71, 72, 76]  # a line that climbs under the tune
for bar, (_, chord) in enumerate(FINALE[1:]):
    at = 99 + bar * 2
    strings([chord[0], chord[2], RISE[bar] + (12 if bar < 3 else 0)], at, 2.12, 0.068 + 0.005 * bar, ((0, 0.8), (0.08, 1), (0.9, 1), (1, 0.2)), 5000)
    choir(chord, at, 2.3, 0.1 + 0.014 * bar, ((0, 0.3), (0.12, 1), (0.8, 0.9), (1, 0)))
choir([48, 55, 60, 64, 67], 107, 4.4, 0.085, ((0, 0.8), (0.1, 1), (0.45, 0.45), (1, 0)))
strings([60, 67, 72], 107, 3.6, 0.045, ((0, 1), (0.5, 0.5), (1, 0)), 2600)
for note, at in ((72, 108.5), (79, 109.0), (76, 109.5)):  # the student, last and alone, with the whole tune
    piano(note, at, 0.34, 0, 0.35, length=3.0)
piano(60, 109.5, 0.24, length=2.5)
for at, gain, pan in ((32, 1, 0), (33, 0.5, -0.4), (33.5, 0.62, 0.4), (33.75, 0.7, -0.3), (37.25, 0.55, -0.5), (37.5, 0.65, 0.5), (37.75, 0.78, 0),
                      (49, 0.95, 0), (50.75, 0.5, -0.4), (51.5, 0.55, 0.4), (69, 1.05, 0), (69.75, 0.6, -0.4), (70.5, 0.7, 0.4), (70.75, 0.6, -0.2)):
    taiko(at, gain, pan)
for start, bars, gain in ((81, 4, 0.8), (99, 4, 0.95)):
    for bar in range(bars):
        for late, g, pan in ((0, 1, 0), (0.75, 0.62, -0.45), (1.25, 0.45, 0.45), (1.5, 0.7, 0.3)) + (((1.75, 0.65, -0.3),) if bar % 2 else ()):
            if start + bar * 2 + late < 106.6 and not 88.4 < start + bar * 2 + late < 89:
                taiko(start + bar * 2 + late, gain * g, pan)
for at in (91, 93, 95, 97):
    taiko(at, 1.0, 0, 1.15)
    taiko(at + 0.75, 0.6, 0.4)

# ================================================================ drums, chapter by chapter
# (from, to, seconds between kicks, kick, clap, hats, sixteenths)
GROOVES = [
    (32, 34, 0.5, 1.0, 0.0, 0.6, 0.0), (34, 38, 0.5, 1.0, 1.0, 1.0, 0.8),
    (40, 45, 1.0, 0.72, 0.0, 0.45, 0.7), (45, 47.5, 0.5, 0.72, 0.45, 0.7, 0.7), (49, 52, 0.5, 1.0, 1.0, 1.0, 0.8),
    (52, 54, 1.0, 0.7, 0.0, 0.4, 0.5), (54, 57, 0.5, 0.78, 0.0, 0.8, 0.5), (57, 59.5, 0.5, 0.88, 0.8, 0.9, 0.8),
    (61, 63, 1.0, 0.68, 0.0, 0.0, 0.5), (63, 65, 0.5, 0.75, 0.0, 0.6, 0.6), (65, 67, 0.5, 0.9, 0.8, 0.9, 0.9), (67, 68, 0.5, 0.95, 0.0, 1.0, 1.0),
    (69, 71, 0.5, 1.0, 1.0, 1.1, 1.0), (71, 76, 0.5, 0.78, 0.55, 0.7, 0.0), (76, 80.5, 0.5, 0.95, 0.9, 1.0, 0.0),
    (81, 89, 0.5, 1.0, 1.0, 1.1, 1.0), (99, 106.4, 0.5, 1.05, 1.15, 1.2, 1.1),
]
kicks = []
for start, end, every, k, c, h, s in GROOVES:
    for at in np.arange(start, end - 0.01, every):
        kicks.append((at, k))
    for at in np.arange(start, end - 0.01, 0.5):
        if h:
            hat(at + 0.25, 0.15 * h, 0.35, 26)
        if s:
            hat(at + 0.125, 0.055 * s, -0.55, 70)
            hat(at + 0.375, 0.065 * s, -0.4, 70)
        if c and (at - 0.5) % 1 == 0:
            clap(at, c)
for bar in range(4):  # half time under the plans: fewer drums, bigger ones
    at = 91 + bar * 2
    kicks += [(at, 1.0), (at + 0.75, 0.75)] + ([(at + 1.5, 0.7)] if bar < 3 else [])
    if bar < 3:
        clap(at + 1.0, 1.35)
        tom(38, at + 1.75, 0.5, -0.4)
    else:
        clap(at + 1.0, 1.35)
    for i in range(8 if bar < 3 else 6):
        hat(at + i * 0.25, 0.1 if i % 2 else 0.06, 0.4 * (-1) ** i, 40)
for at, gain in kicks:
    kick(at, gain)
for start, end in ((44.0, 45.0), (56.0, 57.0), (75.5, 76.0), (88.0, 88.9)):  # small fills into a new thought
    for i, at in enumerate(np.arange(start, end, 0.25)):
        tom([45, 43, 41, 38][i % 4], at, 0.34 + 0.05 * i, -0.5 + 0.33 * (i % 4))
for start, end in ((67.0, 68.7), (79.75, 80.8), (97.75, 98.72)):  # rolls that tighten into the silence
    at, step = start, 0.25
    while at < end - 0.04:
        x = (at - start) / (end - start)
        clap(at, 0.25 + 0.75 * x)
        at += step
        step = 0.25 if x < 0.5 else 0.125

# ================================================================ the mix
# The kick pushes the music and the bass down; a big hit pushes everything else further.
pump = np.ones(N)
for at, gain in kicks:
    i = int(at * SR)
    t = t_of(0.34)
    low = 1 - 0.72 * min(1, gain)
    pump[i : i + len(t)] = np.minimum(pump[i : i + len(t)], low + (1 - low) * np.clip(t / 0.3, 0, 1) ** 1.4)
stand_back = np.ones(N)
for at, depth in HITS:
    i = int(at * SR)
    t = t_of(0.9)
    stand_back[i : i + len(t)] = np.minimum(stand_back[i : i + len(t)], 1 - depth * (1 - np.clip(t / 0.85, 0, 1) ** 1.3))
ease = np.hanning(265)[1:-1]  # 6 ms: a dip with a corner would click too
pump, stand_back = (np.convolve(np.pad(g, 131, mode="edge"), ease / ease.sum(), "valid") for g in (pump, stand_back))
follow = {"music": pump * stand_back, "bass": pump * stand_back, "fx": 0.35 + 0.65 * stand_back, "drums": 0.3 + 0.7 * stand_back, "hits": np.ones(N)}
LEVEL = {"music": 1.25, "bass": 0.86, "fx": 1.1, "drums": 0.9, "hits": 1.0}


def convolve(x, y):
    size = 1 << int(np.ceil(np.log2(N + len(y))))
    return np.fft.irfft(np.fft.rfft(x, size, axis=0) * np.fft.rfft(y, size, axis=0), size, axis=0)[:N]


def space(length, decay, low, high):
    t = t_of(length)
    x = rng.standard_normal((len(t), 2)) * np.exp(-t * decay)[:, None] * np.clip(t / 0.012, 0, 1)[:, None]
    x = highpass(lowpass(x, high), low)
    return x / np.sqrt((x ** 2).sum(0))


for name, floor in (("music", 150), ("fx", 170)):  # the floor belongs to the kick, the bass and the hits
    dry[name] = highpass(dry[name], floor)
big = dry.pop("hits")  # the hits stay out of the glue below, or it would flatten them
mix = sum(dry[b] * (follow[b] * LEVEL[b])[:, None] for b in dry)
mix += 0.5 * convolve(sum(room[b] * (follow[b] * LEVEL[b])[:, None] for b in BUSES), space(1.5, 5.2, 300, 7000))
mix += 0.42 * convolve(hall, space(4.0, 1.8, 330, 6000)) * (0.45 + 0.55 * stand_back)[:, None]
soft = lowpass(highpass(echo, 500), 4200) * 0.95
for n in range(1, 5):  # left, right, left: three sixteenths apart
    late = int(n * 0.375 * SR)
    mix[late:, n % 2] += soft[: N - late].mean(1) * 0.5 ** n * pump[late:]
lean = np.ones(N)  # everything leans back over the bar before a big hit, so the hit can step forward
CUTS = ((CUT_DROP, 32), (48.8, 49), (CUT_GOOD, 69), (CUT_COLLEGE, 81), (CUT_END, 99))
for cut, _ in CUTS:
    a, b = int((cut - 1.6) * SR), int(cut * SR)
    lean[a:b] = 1 - 0.34 * np.linspace(0, 1, b - a) ** 1.2
mix *= lean[:, None]


def loudness_of(x, window):
    """A smooth level, one value for each 5 ms."""
    step = SR // 200
    power = (x[: len(x) // step * step] ** 2).mean(1).reshape(-1, step).mean(1)
    kernel = np.hanning(int(window * 200) | 1)
    return np.sqrt(np.convolve(power, kernel / kernel.sum(), "same")), step


even = 0.2 / np.sqrt((mix[34 * SR : 38 * SR] ** 2).mean())
mix, big = mix * even, big * even
level, step = loudness_of(mix, 0.25)  # gentle glue: 1.6 to 1 above the threshold
squeeze = np.where(level > 0.15, (0.15 / np.maximum(level, 1e-9)) ** 0.375, 1)
mix = mix * np.interp(np.arange(N), np.arange(len(squeeze)) * step, squeeze)[:, None] + big
mix = highpass(mix, 27)
mix += 0.3 * highpass(mix, 320)  # presence

# Below 130 Hz both sides carry the same thing; above it the picture is a little wider.
mid, side = mix.mean(1), (mix[:, 0] - mix[:, 1]) / 2
side = highpass(side, 130) * 1.25
mix = np.stack([mid + side, mid - side], 1)

for cut, back in CUTS:
    a, b = int(cut * SR), int(back * SR)
    mix[a:b] *= (0.012 + 0.988 * np.exp(-np.arange(b - a) / SR * 55))[:, None]  # silence, then the hit

# The quiet chapters are quiet, so the loud ones are loud (seconds, decibels).
ARC = [(0, -3.5), (5.9, -3.5), (6, -3), (12, -2.5), (19, -2.5), (28, -2.5), (28.2, -4), (30, -3.5), (31.6, -1.5), (32, 0),
       (59.4, 0), (59.6, -1), (61, -1), (67, 0), (88.9, 0), (89, -1.5), (90.9, -1.5), (91, -0.7), (98.7, -0.7), (99, 0), (106.9, 0), (107, -2), (112, -2)]
mix *= 10 ** (np.interp(np.arange(N) / SR, *zip(*ARC, strict=True)) / 20)[:, None]
mix *= 0.98
mix = np.where(np.abs(mix) < 0.6, mix, np.sign(mix) * (0.6 + 0.75 * np.tanh((np.abs(mix) - 0.6) / 0.75)))  # rounds off the tips

# Limiter: looks 3 ms ahead and lets go slowly, so nothing clips and nothing crackles.
CEILING = 0.87
block = 32
size = 4 * N
up = np.fft.irfft(np.pad(np.fft.rfft(mix, axis=0), ((0, size // 2 - N // 2), (0, 0))), size, axis=0) * 4
peaks = np.abs(up).max(1)[: size // (4 * block) * 4 * block].reshape(-1, 4 * block).max(1)  # also between samples
need = np.minimum(1, CEILING / np.maximum(peaks, 1e-9))
ahead = 5
need = np.lib.stride_tricks.sliding_window_view(np.pad(need, ahead, mode="edge"), 2 * ahead + 1).min(1)
gain, now = np.empty_like(need), 1.0
for i, wanted in enumerate(need):
    now = min(wanted, now + (1 - now) * 0.006)
    gain[i] = now
smooth = np.hanning(ahead + 2)[1:-1]
gain = np.convolve(np.pad(gain, ahead // 2, mode="edge"), smooth / smooth.sum(), "valid")
mix *= np.interp(np.arange(N), (np.arange(len(gain)) + 0.5) * block, gain)[:, None]
mix[: int(0.05 * SR)] *= np.linspace(0, 1, int(0.05 * SR))[:, None]
mix[-int(0.7 * SR) :] *= np.linspace(1, 0, int(0.7 * SR))[:, None]
with wave.open(sys.argv[1], "wb") as f:
    f.setnchannels(2)
    f.setsampwidth(2)
    f.setframerate(SR)
    f.writeframes((np.clip(mix, -1, 1) * 32767).astype("<i2").tobytes())
print("wrote", sys.argv[1], "peak", round(float(np.abs(mix).max()), 3), "most limiting dB", round(20 * float(np.log10(gain.min())), 1))
