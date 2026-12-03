---
title: "Custom Musics & Sounds"
icon: "compact-disc"
cover: "/assets/wiki/2024-03-13_19.04.24.png"
weight: 150
wiki_group: "College Debt SMP"
nested: true
---

College Debt SMP supports two ways to bring custom audio into the game: **native Music Discs & Goat Horns** published through the website (no voice chat mod required), and live **`audioplayer`** uploads via Simple Voice Chat.

## Native Custom Music Discs & Goat Horns (Web Studio)

Players signed in with their **College Debt Microsoft account** can trim, normalize, and publish custom audio straight from [My College Debt](/account/):

* **[Custom Music Discs](/account/music-discs/):** Upload audio up to **6 minutes**, trim start/end points, adjust loudness, and pick a custom center label color. In-game, place any vanilla music disc into a **Stonecutter** to craft your custom disc. Native discs support jukebox redstone comparators, hopper ejection, and dancing parrots/allays.
* **[Custom Goat Horns](/account/goat-horns/):** Upload clips up to **10 seconds**, configure blow cooldown and audible range (`64`, `128`, or `256` blocks), and craft in-game by placing a **Goat Horn** into a **Stonecutter**.

{{< hint "info" >}}
Newly published or deleted tracks require a server restart (and updated resource packs) to become playable in-game. If the separate audio pack grows past Minecraft's 250 MB server-push limit, a banner on the studio pages and [My College Debt](/account/) will link you directly to the [manual Audio Pack download](/api/audio-pack/download) to enable in your client Resource Packs menu.
{{< /hint >}}

## Audioplayer (Simple Voice Chat)

{{< hint "info" >}}
This feature requires the use of the Simple Voice Chat mod
{{< /hint >}}

The `audioplayer` command allows you to upload any audio file onto a Music Disc or a Goat Horn. To hear the custom audio, proximity voice chat must be enabled/undeafened (the default key bind to toggle this is `N`). Unlike in-game music discs, parrots and allays do not dance when playing a custom audio.

![Minecraft chest inventory showing music discs with tooltip for Pigstep disc renamed to Blitz - Technoblade and custom NBT tags](/assets/wiki/Screenshot%202024-03-12%20014517.png)

## Importing custom audio

Before we touch the command, the server only supports uploading audios with the following criteria:

* File extension ending in either .mp3 or .wav. Videos including those from YouTube must first be converted to audio in those format, and there are sites that can do this for you
* At most 20 minutes long or 100 MB in file size. This limit can be increase by the server admin

To upload, you must either have the audio file on your system or have a web URL that _directly_ link to the audio file.

* Pull from URL: Run `/audioplayer url "https://example.com/myaudio.mp3"` where `https://example.com/myaudio.mp3` is the link to your audio file. Note that the URL must end with the file extension
* Pull from your system: The server can provide a web link for you to upload your file into. Run `/audioplayer filebin` and follow the instructions

{{< embed "https://www.youtube.com/watch?v=tixidvB4Zko" >}}
*Video: Adding and applying custom audio via Filebin*

## Applying custom audio

If you follow the corresponding above steps, the mod will give you the option in chat to apply the custom audio. Hold either the music disc or goat horn you want to customize in your main hand before applying. You will be given a prefill command that allows you to do so.

Additionally, you can append an additional argument at the end enclosed in quotation the title to give to the music disc and horn (e.g. C418 - cat).

Every audio uploaded to the server will have an ID attached to it. You will need the ID in order to apply the same audio to another disc or horn. Run `/audioplayer id` while holding the item containing the audio to retrieve it.

## Audio ID database

Listed are the numerical ID and the associated track that are known to be already imported into the server. Use this if you want to reuse an existing audio.

List might not be up to date.

| ID | Artist | Title |
| --- | --- | --- |
| 2f838ef1-90a8-4893-998d-77365de8f5ce | Technoblade | Blitz |
| b9f1f0d1-d6ad-4f62-b238-64f31b3fcfc5 | HOYO-MiX | Wildfire |
| edda9e97-cad1-401a-a7e0-ddda96753441 | HOYO-MiX | If I Can Stop One Heart From Breaking |
