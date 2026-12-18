# Live DJ for Spotify (Spicetify)

![Live DJ](previews/liveDJ.png)

An animated DJ stage with beat-synced lights, walls in the album colours, lyrics and smooth transitions between songs.

Open it:
- Click the Live DJ button in the Spotify bar.
- Press Ctrl+Alt+D to open or close the settings panel.
- Press Esc to close the panel or leave Club mode.
- While the stage or Club mode is in front: Space = play/pause, Left/Right arrow = previous/next song.

Main settings:
- Stage: scene, size, corner, quality, crowd, winter and Christmas look, camera moves, camera strength and angles.
- Lyrics: Off, Chorus only or Full lyrics.
- Transitions: show the stage during transitions, who crossfades (DJ or Spotify), length (4, 8 or 16 bars), skip intro, cut quiet outro.
- Announcer: off (speech bubble only) or your system voice. Voice and volume can be set. There is a Test announcement button.
- Effects: light intensity, strobe, pyro, timing.
- Buttons: Mix now, Club mode, Test drop, Reset, Copy log.

## Install

Marketplace: open the Spicetify Marketplace in Spotify, search for "Live DJ" and click Install.

Manual:
1. Copy `liveDJ.js` to `%appdata%\spicetify\Extensions`.
2. Run `spicetify config extensions liveDJ.js`.
3. Run `spicetify apply`.

## Performance

When Spotify is not the focused window (for example on a second screen while you play), it keeps running in a saver mode at 30 frames per second, so games keep most of their frame time. It only stops while Spotify is minimised or fully hidden.

## Privacy

- Lyrics come from Spotify. Only when Spotify has none (and lyrics are not set to Off), Live DJ asks lrclib.net and sends the song title, artist, album and duration.
- Cover images load from Spotify's CDN.
- Settings stay in Spotify's localStorage.
- No analytics. No accounts.

## More extensions by gergiooooo

They work well together:

- [Car Radio](https://github.com/gergiooooo/spicetify-car-radio): A retro car radio for Spotify with a dot-matrix display, beat LEDs and sing-along lyrics.
- [Beat Flash](https://github.com/gergiooooo/spicetify-beat-flash): A glowing screen edge that flashes on the beat of the current Spotify song.

## License

MIT. See `LICENSE`.
