---
title: "Host from PC"
description: "Run a multiplayer session from your PC."
icon: "computer"
weight: 230
wiki_group: "Support"
---

In some instances, you may want to host a multiplayer game server right from your PC and allow your friends to join in. Unlike a public game server, your PC is not discoverable beyond your home network unless your ISP gave you a public IP and that you know how to do port forwarding on your gateway. If that sounds too complicated, then there are more streamline options out there.

## Available options

If you're starting from scratch, then these are some of the one we recommended. Note that the list is not exhaustive of all available options in the market.

| Software | Game compatibility | Price | Who need it |
| -------- | ------------------ | ----- | ------------------- |
| [e4mc](https://e4mc.link/) | Minecraft Java 1.17+ | Free | Host only |
| [playit.gg](https://playit.gg/) | [Variety on free tier or all on paid tier](https://playit.gg/#supported-games) | Free or $5/mo | Host only |
| [Tailcat](https://tailscale.com/tailcat) | Any | Free | All players |

### e4mc

[e4mc](https://e4mc.link/) is a Minecraft mod that exposes any singleplayer world as a public server when you enable open to LAN in the game menu. Once you do so, the public URL will be shown in chat that other players can use to join into your world. We recommend this as the default option if you're playing on Minecraft 1.17+.

Important: Make sure you run `/whitelist on` immediately after opening it publicly to prevent any port scanning griefing attempt.

### playit.gg

[playit](https://playit.gg/) does a similar thing to e4mc, but it runs as an external software on your machine and can also work with a variety of other games (or all if you decided to subscribe to the premium plan).

If using with Minecraft, also do `/whitelist on` right after open to LAN.

### Tailcat

Unlike the first two, [Tailcat](https://tailscale.com/tailcat) is a commandline utility that connects everyone together using VPN tunnels. For this reason, all player needs to have Tailcat install on their system for connectivity to work, but it's the most secure method out of the three. It works with any games, and only connected players can access the hosted game session (whitelisting in-game therefore is optional).

To initiate a connection, open Tailcat on your system's Terminal app. If you want to host a Minecraft Java server, for example:
1. Server host: Run `tailcat serve 25565` and share the resulting Tailcat token/address with everyone else.
2. Clients: Run `tailcat forward {shared_token} 25565` and connect to localhost in Minecraft.