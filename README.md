<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
    <img alt="Sovereignty Meter: ships in a harbour, each flying the flag of the country its network operator is registered in" src="docs/assets/banner-light.svg" width="100%">
  </picture>
</p>

Sovereignty Meter is a browser extension for Firefox and Chrome that shows under whose jurisdiction the infrastructure serving the current page is.

Where a server stands and whose law it answers to are different questions. instagram.com, opened from Bulgaria, is served entirely from servers in Bulgaria, yet only 36% of its requests go to a network registered in the EU: the rest belong to Meta, a US company, even when the machines sit inside a Bulgarian ISP. The popup shows both numbers side by side, and the harbour shows who carries the page.


## How it works

For every request a tab completes, the extension records the IP address of the server that answered. It only observes; nothing is blocked or changed. Each address is then looked up in [RIPEstat](https://stat.ripe.net):

- **Jurisdiction** comes from the network the address belongs to: the announced prefix, its origin AS, and the country that AS is registered in with its regional internet registry.
- **Location** comes from MaxMind geolocation of the address. Anycast networks such as Cloudflare often have no meaningful location; those count as unknown, never as outside.

Answers are cached locally by prefix for a week, so most addresses never reach the API. Each ship in the harbour is one operator: its type is the kind of network (hyperscaler, CDN, hosting, local ISP), the flag above is its jurisdiction, a small corner flag is the server's country when it differs. The badge shows the EU-jurisdiction share; the region can be widened to EU + EEA or EU + EEA + Switzerland in the settings.

## Install

Download the latest build from [Releases](https://github.com/rangelovkiril/sovereignty-meter/releases):

- **Firefox 140+:** open the signed `.xpi`; Firefox asks to install it.
- **Chrome 122+:** unzip the Chrome archive, open `chrome://extensions`, turn on *Developer mode*, choose *Load unpacked* and pick the unzipped folder.

## Permissions and privacy

| Permission | Why |
|---|---|
| `webRequest` | Read the server IP of completed requests. |
| `<all_urls>` | `webRequest` only sees hosts it has permission for. |
| `storage` | Per-tab counts, the lookup cache and the region setting, all kept in the browser. |

> [!NOTE]
> The only network traffic the extension makes is to `stat.ripe.net`, and it sends only server IP addresses and AS numbers, never page addresses, hostnames or titles. There are no analytics. Firefox lists this as *browsing activity* in the install prompt, because the set of server addresses says something about the sites you visit.

## Limitations

- Single-page apps that change pages without a full navigation keep adding to the same count.
- Requests served from the browser cache have no server IP; they are counted for the IP their host used earlier on the page, and listed separately if there is none.
- The operator type comes from a small curated table of common networks; everything else is *Other*. The jurisdiction and location do not depend on it.

## Development

Requires Node (version in [`.node-version`](.node-version)) and npm.

```bash
npm ci
npm run dev           # Chrome with hot reload
npm run dev:firefox   # Firefox with hot reload
npm run typecheck
npm test              # node:test, the pure modules in utils/
npm run build         # .output/chrome-mv3
npx wxt build -b firefox   # .output/firefox-mv2
```

The working rules are in [`CLAUDE.md`](CLAUDE.md). A release is cut by pushing a `vX.Y.Z` tag matching `package.json`: CI checks it, signs the Firefox build with Mozilla and attaches both builds to a GitHub release.

## AI use

This is a school project at TUES, built openly with Claude: Claude wrote the code, the author made every decision and reviewed every change. `CLAUDE.md` is in the repository on purpose.

## Credits

Flags from [flag-icons](https://github.com/lipis/flag-icons) (MIT), fonts Nunito and JetBrains Mono (SIL OFL), IP handling by [ipaddr.js](https://github.com/whitequark/ipaddr.js) (MIT). Their licences are in [`public/licenses`](public/licenses).

## License

[MIT](LICENSE).
