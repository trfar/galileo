<p align="center">
  <img src="docs/assets/galileo_banner.png" alt="Galileo" width="640">
</p>

<p align="center"><strong>An agent harness for learning.</strong></p>

<p align="center">
  <a href="https://github.com/trfar/galileo/releases">Releases</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/trfar/galileo/issues">Issues</a>
</p>

Galileo uses AI agents to plan and teach lessons from your current understanding to your goal. It builds a picture of what you understand and how you reason, updated as you learn. It uses your answers and thinking to decide what you need next.

![Galileo teaching session](docs/assets/teaching-session.png)

## How it works

1. **Measure.** The agent finds where your understanding ends on each part the lesson depends on, using your answers, confidence, and thinking.
2. **Plan.** It maps the dependencies from that starting point to your goal. The plan is visible, and the lesson adapts when your understanding turns out different.
3. **Teach.** Each step builds on something you already understand. You predict, get an explanation, and check your understanding. Confusions get repaired before anything is built on them.
4. **Practice.** Separate sessions pose varied problems that require the right knowledge to come to mind without being named first.

**Think out loud.** Thinking fields let you explain your reasoning, uncertainties, and reactions in your own words. Type or dictate. Paste a full local file path (PDF, photo, etc.) into a message and the agent reads it from there. The agent can also research in the background, create visual explanations, mark up your own images (including figures cropped from your PDFs), and build interactive demonstrations.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains in a persistent knowledge graph, linked back to the source sessions. Future teaching and practice sessions draw on it. You can also import notes.

![Galileo knowledge graph](docs/assets/knowledge-graph.png)

## Get started

### Docker

Images are published to GHCR on version tags. Save this as `docker-compose.yml` (or use the repo's), run `docker compose up -d`, then open http://localhost:3000. The first visit creates the admin account:

```yaml
services:
  galileo:
    image: ghcr.io/trfar/galileo:latest # pin a release, e.g. :0.1.3
    restart: unless-stopped
    environment:
      GALILEO_HOST: "0.0.0.0"
      GALILEO_PORT: "3000"
      GALILEO_DATA_DIR: /data
      # Behind a TLS-terminating proxy, cookies are marked Secure automatically.
      # GALILEO_SECURE_COOKIE: "1" # optional override
    ports:
      - "3000:3000"
    volumes:
      - galileo-data:/data

volumes:
  galileo-data:
```

Update with `docker compose pull && docker compose up -d`.

### From source

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
```

Then choose your models and start a session with what you want to understand. Use provider API keys or a [custom OpenAI-compatible endpoint](docs/custom-providers.md) (including a local model server). Dictation supports cloud services, a custom transcription server, and on-device Parakeet. Optional web search is configured under Settings → Providers → Search: Exa needs no key, SearXNG uses your instance, others need a key. See [Getting started](docs/getting-started.md) for setup, and [context, caching, and costs](docs/compaction-accounting.md) for advanced preferences.

## Your keys, your data

- **Your keys and models.** Bring your own provider keys. You pay your providers directly; Galileo adds no subscription or markup. The live cost meter estimates known API costs.
- **Local storage.** Chats, graph, settings, and keys live on your machine as plain files you can inspect. Models, research, and dictation contact external services.
- **Inspectable behavior.** System prompts are visible and editable. Open source under AGPL-3.0.

## Docs and plugins

See the [documentation index](docs/README.md) for all guides, including [development](docs/development.md), [architecture](docs/architecture.md), [keyboard shortcuts](docs/keyboard.md), and [themes](docs/themes.md). For plugins, start with the [authoring guide](docs/plugin-authoring.md) or download the authoring skill from **Settings → Community plugins**; templates live in [`examples/plugins/`](examples/plugins/).

Questions and bug reports: [GitHub Issues](https://github.com/trfar/galileo/issues). Security vulnerabilities: report privately per [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0](LICENSE). Galileo is designed to be self-hosted, and we encourage users to own their data from start to end.
