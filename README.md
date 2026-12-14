# Glyphonic

Glyphonic syncs your favourite songs with the Glyph lights on the Nothing Phone (4a). Pick a song and it builds a light show to match the music. You can preview it, adjust it, and then export a ringtone to use on your phone.

Live site: https://zafin-mohamed.github.io/glyphonic/

It's free and open source. Your music stays in your browser and is never uploaded.

## Why I made it

I wanted the Glyph Bar on my Nothing Phone (4a) to light up to the songs I actually listen to. The options I found were paid apps or ready-made songs made by other people. So I learned how Nothing's ringtone files store their light data and built a tool that makes them.

## What it does

- Opens almost any audio file (MP3, WAV, OGG, M4A and more), up to 100 MB and 10 minutes.
- Builds a light show for the song automatically.
- Shows a live preview of the Glyph Bar while the song plays.
- Lets you add, remove and resize lights by hand.
- Exports an .ogg file that works as a ringtone or notification sound on your phone.

## What you need

- A Nothing Phone (4a). It's the only phone I've tested.
- A recent version of Chrome or Edge. The export needs an audio encoder that these browsers include. Other browsers can open a song and show the preview, but they can't export.
- Glyphonic works on a computer and in Chrome on a phone. You can do everything on your phone, including the export.

## How to use it

1. Open the site and choose a song.
2. Press **Auto-generate light show**. It takes a few seconds, and the lights appear in the lanes under the waveform.
3. Press play to watch the preview next to it. Click or drag on the waveform to jump to any part of the song.
4. Adjust anything you like (see "What each control does").
5. Type a title and press **Export composition**. A .ogg file downloads.
6. Put the file on your phone (next section).

Tip: Glyphonic doesn't trim songs. If you only want one part of a song as your ringtone, cut that part out first and load the clip.

## Putting it on your phone

1. Copy the .ogg file to your phone. Any folder is fine. Use a USB cable, or send it to yourself on WhatsApp or Signal. Avoid Google Drive, because it can change the file and break the lights.
2. On your phone, open **Settings > Glyph Interface > Ringtones**.
3. Choose **Default ringtone**, then **My sounds**, tap **Add new sounds** and pick your file.

The same file also works as a notification sound.

## What each control does

**Zones.** The lanes are Z1 to Z6, plus CAM. Z1 is the top of the Glyph Bar and Z6 is the bottom. CAM is the red camera light. Low sounds like bass light the bottom zones, and high sounds like hi-hats light the top. The ranges adjust a little for each song, so the zones follow whatever is loudest in that song.

**Light density.** How many lights you get. Calm uses fewer, Busy uses more, and Balanced sits in the middle. Press Auto-generate again after changing it.

**Follow.** "All sounds" follows everything you hear, including vocals and melody. "Drums only" follows the beat and mostly ignores the rest. Press Auto-generate again after changing it.

**Drop effects.** At big moments, like the bass coming back in after a build-up, all the zones light up together and then switch off one by one. The speed follows the tempo of the song. Which zones stay lit longest depends on whether the drop is heavy on bass or bright. Ticking or unticking this changes the show straight away.

**Include the red camera light.** Adds the red light next to the camera as a seventh zone and flashes it on the strongest low hits. It's experimental and unofficial. Nothing didn't design it for this, and an update could stop it from working, so if you're not sure, leave it off.

**Hit length.** A hit is one flash of a zone. Hit length is how long a light stays on each time it flashes. It's measured in milliseconds (ms), and 1000 ms is one second. You can pick Snappy (50 ms), Balanced (100 ms), Smooth (200 ms) or Ambient (300 ms). Short flashes feel sharp and suit fast songs. Long ones glow and suit slow songs. It applies to every light and to the exported file.

**Brightness.** How bright the lights are, from 10% to 100%. It affects both the preview and the exported file.

**Clear all hits.** Removes all the lights, the generated ones and the ones you added by hand, so you can start over.

**Editing by hand.** Click a lane to add a hit. Click a hit to remove it. Drag the right edge of a hit to make it longer or shorter. Hits you add by hand are kept when you press Auto-generate again. Editing by hand is made for a mouse, so it's awkward on a phone.

**Preview.** It only lights up while the song is playing, just like the phone. It shows what is in the file, but a screen isn't the real LEDs, so it won't look exactly the same.

## How it works

A short version, for the curious.

1. Your browser opens the audio, and Glyphonic turns it into a picture of how the sound changes over time (a spectrogram, made with an FFT).
2. The sound is split into six pitch ranges, one for each zone.
3. In each range, it looks for the moments when a new sound starts, such as a drum hit, a bass note or a word.
4. It finds the beat of the song, so repeating patterns light the same zones each time, and it looks for drops.
5. The result is a table of brightness values: 60 per second, one column for each zone.
6. That table is compressed and saved in the tags of an Ogg Opus file. The audio is encoded with your browser's built-in Opus encoder.
7. Your phone reads the tags and plays the lights along with the sound.

The file format isn't mine. Other people worked it out, and this project wouldn't exist without SebiAi's notes (see Credits).

## Known problems

- I've only tested it on a Nothing Phone (4a), with a limited number of songs. I don't know how it behaves on other phones or Nothing OS versions, and an update could break it.
- It isn't made for phones with a Glyph Matrix, like the Phone (3) and the Phone (4a) Pro. They work differently.
- The sync isn't perfect on every song. Some songs feel off in places, and on some the lights start a moment after the sound and then stay in step. I'm still improving it.
- Calls from apps like WhatsApp light the Glyph Bar but don't follow the ringtone. That seems to be how the phone handles those calls, and this tool doesn't control it.
- Drop effects can miss a drop that comes straight after a build-up that is already as loud as the drop.
- The beat finder assumes four beats to a bar, so songs in 3/4 won't repeat as neatly.
- Long songs take longer to analyse, which is why there's a 10 minute limit.

## What's next

- Better sync on the songs that still feel off. Your feedback helps most here.
- Testing on other Nothing phones, if their owners want to help.

## Privacy

Your song is read and processed inside your browser. It isn't uploaded anywhere. There's no account and no analytics, and the page itself sets no cookies. The page loads its fonts from Google Fonts, so Google can see that your browser asked for them. Everything else comes from this repository. The page also has a security policy that limits what it's allowed to load.

## A note about flashing lights

The lights can flash quickly, and some songs flash many times a second. If you're sensitive to flashing lights, be careful with the preview and with the exported ringtone.

## Feedback

Found a song that doesn't sync well? Please tell me with this form: https://github.com/Zafin-Mohamed/glyphonic/issues/new/choose

The song name, what felt wrong, and your phone and browser help the most. Please don't include personal details like your phone number or email address. Replies may take a day or two.

## Running it yourself

There's no build step. Download or clone the repository and open index.html through a local server, for example the Live Server extension in VS Code. It runs on your own computer, and nothing is sent anywhere.

## How it was made

I designed and tested Glyphonic myself, using real songs on a real phone. An AI assistant helped me write and explain parts of the code.

## Credits

- [custom-nothing-glyph-tools](https://github.com/SebiAi/custom-nothing-glyph-tools) by SebiAi. Its documentation of the Glyph file format is what this is built on.
- [pako](https://github.com/nodeca/pako) for compressing the light data.
- The fonts Inter, JetBrains Mono and Doto, from Google Fonts.

## Not affiliated with Nothing

Glyphonic is an independent project. It isn't made, endorsed or sponsored by Nothing Technology Limited. "Nothing" and "Glyph" belong to them.

## License

MIT. See the LICENSE file.