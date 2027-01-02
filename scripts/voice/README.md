# Voice Network

[Try the graphs](../../examples/face/README.md#speak-during-play) · [Model record](../../vendor/face/voice.json) · [Sources and licenses](../../vendor/face/NOTICE.md)

**Voice Network → Game’s Network input** (`voicenet.network` → `game.voice` in JSON) gives Game a local English speaker. The wire carries a default speaker, delivery, pace and optional cast and pronunciation settings. The HTML export for a connected game embeds the model. Its JavaScript turns new lines into speech on the player’s device, even offline. A narrator needs just these two nodes.

```js
const announcer = kitNetwork.voice()
function onCatch(points) {
  const line = "You have " + points + " points."
  caption.textContent = line
  announcer.say(line)
}
```

Call `say` after player input. Play a new line to replace the previous one. To animate a face, also connect a fitted model through **Lip Sync 3D** in **Game dialogue** mode to **Game.mesh**. Pass the model to `kitNetwork.voice(hero)` and the returned speaker as `speech` when drawing that model. The same clock drives the mouth and the audio. Use **Recording** for existing performances.

For a faster response to a predictable event, call `announcer.prepare("You win!")` while the level is loading. When the player wins, call `announcer.say("You win!")`. The first call quietly prepares the line in a worker when available. It leaves the current dialogue alone. The second call still works if the event happens early or the line changes. [Star Catcher](../face/star-catcher.html) prepares the next score as you play.

A 2D game can read `announcer.word` and `announcer.viseme` each frame, even with `say(line, { muted: true })`. Each word carries `text`, a zero-based `index` in the spoken line and `start` and `end` in seconds. For “You won 3 stars!” the third word is “three”. `word` is `null` between words. `viseme` names the mouth shape for a sprite, such as `mbp` for closed lips, `aa` for an open mouth or `rest` in a pause. [Echo Steps](https://nanoodle.com/examples/face/echo-steps/) highlights each number as the narrator reads it.

## Direct a line

**Studio 5.** Choose a delivery in Voice Network to set the default for every cast member. In [Starport Radio](https://nanoodle.com/examples/face/starport-radio/), tap a portrait and then tap each delivery. Every tap plays the same text and take. The [delivery ParticleGAN](DELIVERY.md) receives the setting alongside the speaker and the same learned particle. It predicts timing, pitch and energy together. The game applies the same playback processing to all three readings.

| Delivery | Sound |
| --- | --- |
| `natural` | The character’s original reading |
| `upbeat` | Usually faster, with more pitch movement |
| `gentle` | Usually slower, with less pitch movement |

In a game you can change just one line. These calls use the same speaker and take. Use the same options to prepare and play a likely reply.

```js
const captain = kitNetwork.voice()
const reply = "I’m right here."
const options = { delivery: "gentle", take: 2 }
captain.prepare(reply, options)

// In the player's tap handler
captain.say(reply, options)
```

The next `say` without a delivery returns to the node default. To explicitly request the original reading, pass `{ delivery: "natural" }`. Word and mouth timing change with the performance.

## Four characters on one wire

[Play Starport Radio](https://nanoodle.com/examples/face/starport-radio/) to hear the cast and try the voice quiz. To reuse the [graph](../../examples/face/starport-radio.json), open **Cast** in Voice Network and enter the four assignments below. Use **Try voice** to hear the same line from different cast members.

```text
Pip = bright
Sol = warm
Lux = clear
Moss = deep
```

```js
const pip = kitNetwork.voice("Pip")
const sol = kitNetwork.voice("Sol")
pip.say("Come in, Starport. Do you read me?")
sol.prepare("Loud and clear, Pip.")

// On a later event
sol.say("Loud and clear, Pip.")
pip.say("Look up!", { delivery: "upbeat" })
pip.stop() // Stops Pip, leaves Sol alone.
```

Each name returns the same speaker for the life of the game. Its `text`, `word`, `viseme`, `active` and `stop()` belong to that character. To bind a fitted model, pass it on the first call, as in `kitNetwork.voice("Pip", hero)`. Play short lines on events and draw captions during playback. Use `kitNetwork.voice.names` to list the IDs. An unknown name raises an error. The default `kitNetwork.voice()` is still available for narration.

Start with a single short line after the first tap or key press. If the browser blocks workers, speech is computed on the page and `prepare` cannot run in the background. Wait for the first speaker's `active` flag to clear before starting a group. You can overlap characters once audio is running. Keep captions visible in case a device is slow to start.

The graph saves the mapping, so reloading or changing the speaking order preserves the voices. This is a fixed cast of synthetic speakers. It does not enroll players or remember conversations. Give each character a distinct preset for the clearest contrast. Up to four names are allowed. Start each name with a letter, then use English letters, digits, underscores or hyphens, up to 24 characters in total. Case is ignored.

Run `node scripts/face/make-cast.mjs face-runs` from the website root to replay the [authored game](../../examples/face/starport-radio/game.txt) and its playtests with the matching JavaScript SDK and Chromium installed. Open `face-runs/starport-radio.html` to play offline.

## Four readings of a line

In [Starport Radio](https://nanoodle.com/examples/face/starport-radio/), tap Pip, choose **Take 2** and tap Pip again. Listen for changes in rhythm and pitch. Use **Hear all four** to compare the whole cast on the selected reading. **Play scene** and **Voice quiz** use Take 1.

```js
const pip = kitNetwork.voice("Pip")
const line = "Can you hear me up here?"
pip.prepare(line, { take: 2 })
// Call from a game event
pip.say(line, { take: 2 })
```

Choose 1–4 for a whole line. Omitted or invalid values use Take 1. You can still set `delivery` and `rate`. Pass the same options to `prepare` and `say`. Takes use different rows of the learned phrase distribution. On short words, two readings may sound similar. Take numbers for a recording in Lip Sync 3D have a separate meaning.

## Names in a game

In Voice Network, open **Pronunciations**. Write up to eight readings, one per line.

```text
Nyx = nicks
XP = experience points
```

Calling `announcer.say("Nyx earned 5 XP!")` now reads “nicks earned five experience points!” with the original caption. The spelling list travels with that voice, so any game that uses the wire gets the same pronunciations. A name is one word, its reading one to four words, each up to 24 English letters. Matching ignores case. Substitutions apply once before built-in abbreviations. Unfamiliar spellings may still need a little experimentation.

## What went into the voice

For this English voice we used recorded speech, its transcript, and the start and end of each speech sound. CMUdict supplied pronunciations and vowel stress. During preparation, we measured the pitch, volume and frequency content of the recording every 5 milliseconds.

| Training speech | Readers | Clips | Approximate duration |
| --- | ---: | ---: | ---: |
| CMU ARCTIC (SLT, BDL, CLB and RMS) | 4 | 3,589 | 3.1 hours |
| LibriSpeech train-clean-100 | 251 | 21,043 | 74.0 hours |

These are the acoustic filter’s training clips after alignment checks and splitting by prompt. Durations sum the final alignment time of each accepted clip, including pauses. We split the longer audiobook clips into 63,746 phrases for training. The five source ParticleGANs used the same four ARCTIC speakers, with a speaker label on every measurement. For each phrase we measured pitch, timing and emphasis. We also measured syllable accents, the shape of vocal pulses, the way consecutive pulses differ and the sound of unvoiced air.

One training example is the word “three” in CMU ARCTIC `arctic_a0031`. The dictionary gives `TH R IY1`. The 1 marks stress on the vowel “ee”. The recordings tell us how long each person spent on each sound.

| Reader | “th” | “r” | “ee” |
| --- | ---: | ---: | ---: |
| SLT | 125 ms | 81.25 ms | 81.25 ms |
| BDL | 140 ms | 70 ms | 70 ms |

For example, when the score changes, a game can say “Only two left!” and then “Only one left!” without a recording of either line. The game carries the trained weights, selected particle rows and pronunciations. The original recordings stay out of the export.

## What is generated

**All eleven voice generators use conditional ParticleGAN.** Each learned its own prior of 20,000 particles. The first five produce the sound source and performance. The browser runs the trained generators on a compact set of those rows. It holds the speaker label fixed, including when a game changes the take. The accent generator has four additional contexts per speaker. The same text and options replay the same performance in the same player.

| Signal | Training examples | Generated values | Rows kept | Checkpoint |
| --- | ---: | --- | ---: | ---: |
| Vocal pulse | 273,401 | 48 samples of a pitch-aligned residual | 128 | 5,000 |
| Unvoiced air | 54,925 | 64 samples | 512 | 20,000 |
| Delivery | 3,589 | Pitch, duration, energy and vocal register for a phrase | 204 per speaker | 10,000 plus 8,400 for the delivery input |
| Accent | 42,365 | 15 values describing a syllable | 32 per context | 4,000 |
| Phonation | 156,545 | Small fluctuations over 12 vocal cycles | 128 | 7,500 |

The [other six generators](SEQUENCES.md) each keep 64 learned rows. On development examples we compared each exported generator with the model we initialized it from. Each row uses a different loss. Compare the two numbers within a row. Smaller is better.

| Generator | Job | Initial loss | Studio 5 loss |
| --- | --- | ---: | ---: |
| Spelling | Turns unfamiliar words into speech sounds | 0.29808 | 0.28918 |
| Acoustic filter | Predicts the length and resonances of each speech sound | 0.63301 | 0.62767 |
| Accent selection | Scores which generated accent fits a syllable in context | 2.84097 | 2.58824 |
| Stability | Controls variation from one vocal cycle to the next | 0.48196 | 0.48158 |
| Waveform detail | Refines harmonics and breath | 0.53186 | 0.53111 |
| Frequency bands | Corrects energy and phase across the spectrum | 0.54468 | 0.54288 |

The [component checks](sequence-report.json) measure each task separately. See [recognition, character identity and quality on complete lines](DELIVERY.md#held-out-measurements) and [exact pronunciation by word](DELIVERY.md#pronunciation).

These six started from the previous supervised weights. We trained every convolution together with its particle projection and learned prior, using an adversarial loss and paired examples. The 144-channel acoustic generator inherits its earlier training from aligned speech and two teachers. Games only need the exported generators, word lists, calibration and player.

A word’s spelling selects its particle consistently across characters. A line’s text and take select the other temporal particles. Try changing the take on a line with a new character name to vary phrasing while keeping its pronunciation.

The [voice module](../../vendor/face/voice.mjs) takes 1,188,401 bytes. The [English pronunciation model](../../vendor/face/phones.mjs) adds 78,637 bytes. Together the eleven generators have 822,058 weights and biases and 61,184 stored latent values, shared across all four speakers. This count excludes calibration and dictionary entries. The player synthesizes mono audio at 16 kHz. Neither training recordings nor the speech evaluators are part of an exported game. The [model record](../../vendor/face/voice.json) gives the steps, settings, hashes and particle selection. The [training notes](TRAINING.md) map each part to its source.

## How closely the generators match the data

The [sequence report](sequence-report.json) compares the six new generators with their starting weights and checks that the JavaScript player responds to their learned particles. The [source report](particles-test.json) compares the five source distributions with held-out examples. We looked at 40 evenly spaced quantiles for each output coordinate and averaged the absolute errors in normalized units, weighting each condition equally. The constant baseline predicts the training mean for each condition. Smaller is better.

| Signal | Held-out examples | Constant | Full bank | Game bank |
| --- | ---: | ---: | ---: | ---: |
| Vocal pulse | 37,832 | 0.298 | 0.047 | 0.062 |
| Unvoiced air | 7,227 | 0.301 | 0.037 | 0.041 |
| Delivery | 472 | 0.259 | 0.053 | 0.064 |
| Accent | 5,878 | 0.361 | 0.109 | 0.157 |
| Phonation | 22,029 | 0.290 | 0.076 | 0.085 |

Keeping fewer rows costs some coverage in all five banks. These numbers measure the distributions of individual generated features. See the [listening and measurement guide](METRICS.md) for the separate tests on complete lines, the selection rule, speed and limitations.

## Listen and measure

With the matching Studio 5 `nanoodle-js` checkout as a sibling folder, Node 24 and Python 3.12, run these commands from the website root. You can also set `NANOODLE_JS` to an absolute checkout path. Each command writes to a fresh destination.

```sh
python scripts/voice/voice_lab.py audition "Can you hear me up here?" --take 2 --out face-runs/radio
node scripts/voice/audition.mjs --speaker deep --out face-runs/deep
```

The first command saves four WAVs and `timings.json` with words, phones, mouth cues and the selected rows. The second renders a list with one voice. Use `--lines lines.json` for your own JSON array of English strings. For a browser measurement install Playwright and its browsers, then run `node scripts/voice/benchmark.mjs --browser chromium --rounds 5`. Firefox is supported too. Use `--delivery upbeat` or `--delivery gentle` to measure those readings.

To run a small search against speech measurements with the exported weights fixed, follow [Score and tune a voice](METRICS.md#score-and-tune-a-voice). Use short, repeatable lines and listen to both versions, especially names, numbers and final consonants.

## Evaluation data

The offline evaluation file `scripts/voice/calibration-dev.json` contains prompts and
measurements derived from SLT, BDL, CLB and RMS recordings and phoneme labels.
The [CMU ARCTIC source notices](../../vendor/face/NOTICE.md#cmu-arctic) apply. Games do not include this file.
