# Glyphonic

Glyphonic is a free website that makes the Glyph Bar on a Nothing Phone (4a) light up in time with your own songs. You load a song, it builds a light show for it, you watch a preview, and then you export a ringtone or notification sound and put it on your phone.

Live site: https://zafin-mohamed.github.io/glyphonic/

Everything runs in your browser. Your audio is never uploaded anywhere, and there are no accounts.

## Why I made it

I wanted my own songs to light up the Glyph Bar on my Nothing Phone (4a). The options I found were paid apps and collections of songs that somebody else had already done, and I wanted to use my own music. So I read how the Nothing ringtone files store their light data and built a tool that makes them.

I'm a student and this is one of my bigger projects, so it isn't perfect. I'd really like to hear where it falls short.

## What it can do

- Open almost any audio file (MP3, WAV, OGG, M4A and so on), up to 100 MB and 10 minutes.
- Make a light show for the song automatically.
- Show a live preview of the Glyph Bar while the song plays.
- Let you add, remove and resize lights by hand.
- Export an .ogg file that you copy to your phone and use as a ringtone or notification sound.

## What you need

- A Nothing Phone (4a). It's the only phone I've tested.
- A recent Chrome or Edge on your computer. The export uses an audio encoder that those browsers have built in. Other browsers can open a song and show the preview, but they can't export.

## How to use it

1. Open the site.
2. Load a song. Ringtones are usually short, so a clip of the part you like works better than a whole track. The tool doesn't trim songs, so cut the clip first if you want a short one.
3. Press Auto-generate light show. It takes a few seconds. The lights appear in the lanes under the waveform.
4. Press play and watch the preview on the right. Click or drag on the waveform to jump to any part of the song.
5. Change anything you like (see "What each control does" below).
6. Type a title, press Export composition, and a .ogg file downloads.
7. Copy the file to your phone and set it as your ringtone (next section).

## Putting it on your phone

1. Copy the .ogg file to your phone with a USB cable, or send it to yourself on WhatsApp or Signal. Don't use Google Drive, because it can change the file and break the light data.
2. On the phone, move the file into Internal storage > Ringtones > Compositions. Make the Compositions folder if it isn't there.
3. Open Settings > Glyph Interface > Ringtones and pick your composition. Notification sounds work the same way.

These steps come from Nothing's support pages and the community. The menu names on your phone might be a little different.

## What each control does

**The zones.** The lanes are named Z1 to Z6, plus CAM. Z1 is the top of the Glyph Bar and Z6 is the bottom. CAM is the red camera light. Low sounds like bass go to the bottom zones and high sounds like hi-hats go to the top. The ranges shift a little for every song, so the zones follow whatever is loudest in that song.

**Light density.** How many lights there are. Calm uses fewer, Busy uses more, and Balanced is in between. After you change it, press Auto-generate again.

**Follow.** "All sounds" makes the lights follow everything you hear, including vocals and melody. "Drums only" follows the beat and mostly ignores the rest. After you change it, press Auto-generate again.

**Drop effects.** At big moments, like the bass slamming back in after a build-up, all the zones light up together and then let go one by one. How fast that happens depends on the tempo of the song. Which zones stay on longest depends on whether the drop is heavy on bass or bright. Ticking or unticking it changes the show straight away.

**Include the red camera light.** Adds the red light next to the camera as a seventh zone. It flashes on the strongest low hits. This is experimental and unofficial. Nothing didn't make it for this, and an update could stop it working, so if you're not sure, leave it off.

**Hit length.** A hit is one flash of a zone. Hit length is how long a light stays on each time it flashes. It's measured in milliseconds (ms), and 1000 ms is one second. There are four choices: Snappy (50 ms), Balanced (100 ms), Smooth (200 ms) and Ambient (300 ms). Short ones feel sharp and suit fast songs. Long ones glow and suit slow songs. It applies to every light and to the exported file.

**Brightness.** How bright the lights are, from 10% to 100%. It changes the preview and the exported file.

**Clear all hits.** Removes every light, the generated ones and the ones you added, so you can start again.

**Adding lights by hand.** Click a lane to add a hit, click a hit to remove it, and drag the right edge of a hit to make it longer or shorter. Lights you add by hand stay when you press Auto-generate again.

**The preview.** It only lights up while the song is playing, like the phone does. It's a close picture of the data in the file, but a screen isn't the real LEDs, so it won't look exactly the same.

## How it works

This is the short version, for anyone who's curious.

1. The browser opens the audio, and I turn it into a picture of its sound over time (a spectrogram, using an FFT).
2. The sound is split into six pitch ranges, one for each zone.
3. In each range I look for the moments where a new sound starts, like a drum hit, a bass note or a word.
4. I find the beat of the song, so repeating patterns light the same zones each time, and I look for drops.
5. All of that becomes a table of brightness values, 60 per second, one column for each zone.
6. The table is compressed and stored in the tags of an Ogg Opus file. The audio itself is encoded with the browser's built-in Opus encoder.
7. The phone reads the tags and plays the lights along with the sound.

The file format isn't mine. Other people worked it out, and I couldn't have done this without SebiAi's notes (see Credits).

## Known problems

- I've only tested it on a Nothing Phone (4a), with a handful of songs. I don't know about other phones or Nothing OS versions, and an update could break it.
- It isn't made for phones with a Glyph Matrix, like the Phone (3) and the Phone (4a) Pro. They work differently.
- The sync isn't perfect on every song. Some songs feel off in places, and on some the lights start a moment after the sound and then stay in step. I'm still working on it.
- Calls from apps like WhatsApp light the Glyph Bar but don't follow the ringtone. That seems to be how the phone handles those calls, and this tool doesn't control it.
- Drop effects can miss a drop that comes straight after a build-up that is already as loud as the drop.
- The beat finder assumes four beats to a bar, so songs in 3/4 won't repeat as neatly.
- Long songs take longer to analyse, which is why there's a 10 minute limit.

## What I want to do next

- Make the sync better on the songs that feel off. That's where your feedback helps most.
- Try other Nothing phones, if people who own them want to test.

## Privacy

Your song is read and processed inside your browser. It isn't uploaded anywhere. There's no account and no analytics, and the page itself sets no cookies. The page loads its fonts from Google Fonts, so Google can see that your browser asked for them. Everything else comes from this repository. The page also has a security policy that limits what it's allowed to load.

## A note about flashing lights

The lights can flash quickly, and some songs flash many times a second. If you're sensitive to flashing lights, be careful with the preview and with the exported ringtone.

## Feedback

Please tell me when a song feels off. Use the "A song feels off" form: https://github.com/Zafin-Mohamed/glyphonic/issues/new/choose

The song name, what felt wrong, and your phone and browser help the most. Please don't put personal details like your phone number or email in a report. I'm a student, so replies might take a day or two.

## Running it yourself

There's no build step. Download or clone the repository and open index.html through a local server, for example the Live Server extension in VS Code. The code is plain HTML, CSS and JavaScript.

## About how this was made

I built Glyphonic as a learning project. I designed it, decided what it should do, and tested it on my own phone with real songs. I used an AI assistant to help me write and explain parts of the code.

## Credits

- [custom-nothing-glyph-tools](https://github.com/SebiAi/custom-nothing-glyph-tools) by SebiAi. Its documentation of the Glyph file format is what this is built on.
- [pako](https://github.com/nodeca/pako) for compressing the light data.
- The fonts Inter, JetBrains Mono and Doto, from Google Fonts.

## Not affiliated with Nothing

Glyphonic is an independent project. It isn't made, endorsed or sponsored by Nothing Technology Limited. "Nothing" and "Glyph" belong to them.

## License

MIT. See the LICENSE file.