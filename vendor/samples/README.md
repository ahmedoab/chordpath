# Recorded instruments

ChordPath's piano, acoustic guitar and bass are recordings, a note every few
semitones (the player shifts the nearest recording to the notes between).
They are loaded by `daw/samples.js` and used by the writing screens' player
(`audio.js`) and the DAW (`daw/engine.js`).

| Folder    | Instrument | Source | Licence |
|-----------|------------|--------|---------|
| `piano/`  | Yamaha C5 grand piano | *Salamander Grand Piano* by Alexander Holm, as published for Tone.js at tonejs.github.io/audio/salamander | [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/) |
| `guitar/` | Acoustic guitar | University of Iowa Electronic Music Studios, *Musical Instrument Samples* (theremin.music.uiowa.edu), edited for the [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) collection by Nicholaus Brosowsky | Free to use "in your research or music projects without restriction" (University of Iowa) |
| `bass/`   | Electric bass | Karoryfer Samples (karoryfer.com), edited for the tonejs-instruments collection | Karoryfer's free libraries are released for free use (CC0 or Creative Commons Attribution, depending on the library); credited here either way |

The files are unchanged MP3s from those collections. When they are played,
the silence before each note's attack is cut away so notes land on the beat.
