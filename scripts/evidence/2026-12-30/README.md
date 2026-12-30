# The last crossing

The [starter workflow](https://nanoodle.com/noodle-graph.json) uses a
[ferry sketch](https://nanoodle.com/demo-seed.jpg) drawn for this example.
We recorded one run with Nanoodle JS 0.33.0 on 30 December 2026.

Vision counted three birds and described a ferry moving to the right. It
left out the position of the sun. Only words reach the image model, so the
[travel print](https://nanoodle.com/demo-sample.jpg) keeps the count and
direction but places the sun on the opposite side. The [five-second film](https://nanoodle.com/demo-sample.mp4)
starts from the print. [Sarah](https://nanoodle.com/demo-narration.mp3)
reads the same paragraph that went to the image model. The two players are
independent.

NanoGPT reported $0.1321172225 across vision, writing, illustration and film.
Speech had no separate charge in the response. At $0.068 per thousand
characters, 198 characters add an estimated $0.013464. The estimated total
is **$0.146**. Signed-out playback uses the recording for free.

## Checking the files

[The capture record](last-crossing.json) includes SHA-256 hashes of the
six connected steps and wires, the original sketch, both texts, the three
media outputs and the two smaller web copies. The editor layout and the
unconnected note can change independently. The note ID separates this
starter from older saved projects with the same wiring.

The print was resized from 2736 × 1536 to 1140 × 640 with Sharp and saved
as a 4:4:4 JPEG at quality 91 using MozJPEG. The film was encoded with the
settings in `scripts/gen-demo-clip.mjs`. The voice track is the original MP3.

Run `node scripts/check-starter-recording.mjs` and
`node scripts/gen-model-samples.mjs --check` offline. After a new recording,
update the capture record and rebuild the picker previews with
`node scripts/gen-model-samples.mjs`.
