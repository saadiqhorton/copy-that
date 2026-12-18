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
    default: { model: ollama.chatModel(process.env.E2E_MODEL ?? 'deepseek-v4.1-flash:cloud') },
  },
  // Test-only account for a fresh local instance (never a real one).
  credentials: {
    owner: { username: 'owner@example.com', password: process.env.E2E_OWNER_PASSWORD ?? 'explore-account-1' },
  },
  secrets: {
    passphrase: process.env.E2E_PASSPHRASE ?? 'explore clipboard passphrase',
  },
  targets: [{
    engine: web(),
    app: {
      // Start the backend first (scripts/dev-backend.sh), then `npm run dev`.
      url: process.env.APP_URL ?? 'http://localhost:5173',
      permissions: { 'clipboard-read': 'grant', 'clipboard-write': 'grant' },
    },
  }],
} satisfies E2EConfig;
