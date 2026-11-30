import { Buffer } from "node:buffer";
import { mkdir, writeFile } from "node:fs/promises";

const sampleRate = 24_000;
const durationSeconds = 48;
const beatSeconds = 0.6;
const sampleCount = durationSeconds * sampleRate;
const dataBytes = sampleCount * 2;

const chordNotes = [
  [48, 55, 60, 63],
  [44, 51, 56, 60],
  [51, 55, 58, 63],
  [46, 53, 58, 62],
];

function tone(note, time) {
  const frequency = 440 * 2 ** ((note - 69) / 12);
  const phase = 2 * Math.PI * frequency * time;
  return Math.sin(phase) + 0.2 * Math.sin(2 * phase);
}

const wave = Buffer.alloc(44 + dataBytes);
wave.write("RIFF", 0);
wave.writeUInt32LE(wave.length - 8, 4);
wave.write("WAVEfmt ", 8);
wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20);
wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(sampleRate, 24);
wave.writeUInt32LE(sampleRate * 2, 28);
wave.writeUInt16LE(2, 32);
wave.writeUInt16LE(16, 34);
wave.write("data", 36);
wave.writeUInt32LE(dataBytes, 40);

for (let index = 0; index < sampleCount; index++) {
  const time = index / sampleRate;
  const beat = Math.floor(time / beatSeconds);
  const beatTime = time - beat * beatSeconds;
  const bar = Math.floor(beat / 4);
  const chord = chordNotes[bar % chordNotes.length];
  const step = Math.floor(beatTime / (beatSeconds / 2));
  const stepTime = beatTime - (step * beatSeconds) / 2;
  const note = chord[(beat + step + Math.floor(bar / 4)) % chord.length] + 12;

  const pluck = 0.13 * Math.min(1, stepTime * 100) * Math.exp(-10 * stepTime);
  const bass = 0.12 * Math.min(1, beatTime * 140) * Math.exp(-5 * beatTime);
  const kick =
    0.16 *
    Math.sin(2 * Math.PI * (52 * beatTime + 0.8 * (1 - Math.exp(-36 * beatTime))));
  const fade = Math.min(1, time / 0.015, (durationSeconds - time) / 0.05);
  const signal =
    pluck * tone(note, stepTime) +
    bass * tone(chord[0] - 12, beatTime) +
    kick * Math.exp(-21 * beatTime);

  wave.writeInt16LE(Math.round(signal * fade * 32767), 44 + index * 2);
}

const audioDirectory = new URL("../public/audio/", import.meta.url);
await mkdir(audioDirectory, { recursive: true });
await writeFile(new URL("basement-signal.wav", audioDirectory), wave);
