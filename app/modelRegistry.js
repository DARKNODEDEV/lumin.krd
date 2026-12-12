export const MODEL_REGISTRY = [
  {
    key: "venice-uncensored",
    name: "Venice Uncensored",
    provider: "Venice",
    mode: "unfiltered",
    access: "venice-trial",
    brand: "venice",
  },
  {
    key: "deepseek-flash",
    name: "DeepSeek Flash",
    provider: "DeepSeek",
    mode: "unfiltered",
    access: "pro",
    brand: "deepseek",
  },
  {
    key: "gemini",
    name: "Gemini",
    provider: "Google",
    mode: "safe",
    access: "free",
    brand: "gemini",
  },
  {
    key: "chatgpt",
    name: "ChatGPT",
    provider: "OpenAI",
    mode: "safe",
    access: "free",
    brand: "openai",
  },
];

export const DEFAULT_MODEL_KEY = "gemini";
