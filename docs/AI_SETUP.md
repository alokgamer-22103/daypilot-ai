# AI Provider Setup (BYOK)

DayPilot AI supports Bring-Your-Own-Key (BYOK) for external AI providers as well as a built-in rule-based planner when no key is configured.

## Supported Modes
1. **Rule-based / Manual (Default)**: Works offline and online with zero API keys.
2. **Google Gemini**: Provide your own Gemini API key in Settings → AI Provider. Keys are encrypted at rest with AES-GCM-256 on the Cloudflare Worker and are never logged or embedded in Flutter source code.
3. **OpenAI**: Provide your own OpenAI API key in Settings → AI Provider. Usage-based billing applies on your OpenAI account.
4. **Local AI (Windows Desktop)**: Configure a local OpenAI-compatible endpoint (e.g., `http://127.0.0.1:11434/v1/chat/completions` for Ollama). Keep local endpoints bound to `127.0.0.1` and never expose them publicly.

## Privacy & Consent
- DayPilot AI requires explicit user consent (`ai_data_consent`) before sending schedule/profile context to external AI providers.
- Users can test connections, delete stored API keys, or switch back to rule-based mode at any time.
