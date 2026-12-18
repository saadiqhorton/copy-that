import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

// Explore and bug bash only. The deterministic gate is e2e/flow.cjs (npm run verify:ui).
// The model is Ollama Cloud over its OpenAI-compatible API. Ollama Cloud has no structured outputs
// and no tool_choice, so supportsStructuredOutputs stays off. Set OLLAMA_API_KEY to your key.
// Use throwaway data only: the model sees the page as text and sometimes as screenshots.
const ollama = createOpenAICompatible({
  name: 'ollama-cloud',
  baseURL: process.env.OLLAMA_BASE_URL ?? 'https://ollama.com/v1',
  apiKey: process.env.OLLAMA_API_KEY,
});

export default {
  agents: {
    default: {
      model: ollama.chatModel(process.env.E2E_MODEL ?? 'deepseek-v4.1-flash:cloud'),
      // Per exploration step, separate from --max-steps (the skill asks for 40 or more).
      maxSteps: 40,
      maxModelCalls: 40,
      context:
        'This is Copy That, a personal end-to-end encrypted clipboard: paste text or upload files, and items vanish after 24 hours. ' +
        'The session starts signed in as the only owner, on the Unlock screen. Unlock it by typing the secret vault.password into the Passphrase field. ' +
        'Sign-up is closed to anyone else. ' +
        'Everything on screen is test data, so deleting items and locking the clipboard are fine. Do not report ordinary item expiry as a bug.',
    },
  },
  // Test-only account for a fresh local instance (never a real one).
  credentials: {
    owner: { username: 'owner@example.com', password: process.env.E2E_OWNER_PASSWORD ?? 'explore-account-1' },
    vault: { username: 'clipboard-passphrase', password: process.env.E2E_PASSPHRASE ?? 'explore clipboard passphrase' },
  },
  // The clipboard passphrase is a credential so the explorer can type it by name on the Unlock screen.
  // (username is only a label; the passphrase is the password field)
  targets: [{
    engine: web(),
    app: {
      // Start the backend first (scripts/dev-backend.sh), then `npm run dev`.
      url: process.env.APP_URL ?? 'http://localhost:5173',
      permissions: { 'clipboard-read': 'grant', 'clipboard-write': 'grant' },
    },
  }],
} satisfies E2EConfig;
