# Demo examples

`/demo` shows real results of the real pipeline on public-domain recordings, processed once and
stored here as static JSON (`examples/NN-<id>.json`, validated with `DemoExampleSchema`). The
demo pages make no API call and cost nothing; their chunk is loaded only when someone opens them.

**Rules:** only public-domain or self-recorded audio; the recording is linked from the demo,
never committed; no Cyrillic text (the repository is public) — `examples.test.ts` checks it.
The texts are kept as they came out, recognition mistakes included (e.g. "For score" in the
1914 Gettysburg record): the demo shows what the app really does.

## Recordings (made 2026-12-12)

| Fixture                          | Recording                                                                                                                                                           | Licence                                           | Mode                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------- |
| `01-moon-speech-summary.json`    | [John F. Kennedy, Rice University, 1962](https://commons.wikimedia.org/wiki/File:Jfk_rice_university_we_choose_to_go_to_the_moon.ogg), 7:30–11:30 of the 17:40 file | Public domain (work of the US federal government) | summary, English → German          |
| `02-gettysburg-translation.json` | [Harry E. Humphrey, Lincoln's Gettysburg address, Victor 35377, 1914](https://www.loc.gov/item/jukebox-262416/) (Library of Congress National Jukebox)              | Public domain in the US (published before 1923)   | translation, English → Spanish     |
| `03-la-fontaine-transcript.json` | [La Fontaine, Le Corbeau et le Renard, read by Jean Lambert](https://archive.org/details/fables_de_la_fontaine_01_jl_0809_librivox) (LibriVox, track 02)            | Public domain (LibriVox)                          | transcript, French (auto-detected) |

The JFK excerpt was cut without re-encoding:
`ffmpeg -ss 450 -t 240 -i Jfk_rice_university_we_choose_to_go_to_the_moon.ogg -c copy jfk-rice-excerpt.ogg`.

## Making a fixture

`apps/api/scripts/make-demo-fixture.ts` runs a local file through `prepareAudio` + `processMedia`
with the providers configured in `.env` — the real ones, so it costs money (cents per recording).
Manual only, never in CI. From the repository root, e.g. the first example:

```bash
pnpm --filter @voxscribe/api demo:fixture --file jfk-rice-excerpt.ogg --order 01 \
  --id moon-speech-summary --mode summary --source en --target de \
  --title "We choose to go to the Moon" \
  --description "Four minutes of John F. Kennedy's 1962 speech on the space effort at Rice University, summarized in German." \
  --recording-name "John F. Kennedy, address at Rice University, Houston, 12 September 1962 (excerpt 7:30–11:30)" \
  --recording-url https://commons.wikimedia.org/wiki/File:Jfk_rice_university_we_choose_to_go_to_the_moon.ogg \
  --licence "Public domain (work of the US federal government)"
```

The others: `--mode translation --source en --target es` and `--mode transcript --source auto`,
with their own titles and sources (see the fixtures). The script refuses the fake providers unless
`--allow-fake` is given (a dry run of the script). Read the texts before committing a fixture.
