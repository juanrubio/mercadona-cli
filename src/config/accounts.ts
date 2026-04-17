import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";

export interface Profile {
  email: string;
  postalCode: string;
  warehouse: string;
  customerUuid: string;
}

export interface TokenData {
  accessToken: string;
  expiresAt: string; // ISO date
}

interface Config {
  activeProfile: string;
  profiles: Record<string, Profile>;
}

interface Tokens {
  [profileName: string]: TokenData;
}

const CONFIG_DIR = join(homedir(), ".mercadona");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");
const TOKENS_FILE = join(CONFIG_DIR, "tokens.json");
const STATE_FILE = join(CONFIG_DIR, "state.json");

// Profile override (set via --profile flag)
let _profileOverride: string | null = null;

export function setProfileOverride(name: string) {
  _profileOverride = name;
}

function resolveProfileName(explicit?: string): string {
  return explicit ?? _profileOverride ?? getConfig().activeProfile;
}

function ensureDir() {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }
}

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return fallback;
  }
}

function writeJson(path: string, data: unknown) {
  ensureDir();
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
}

// Config operations
export function getConfig(): Config {
  return readJson<Config>(CONFIG_FILE, { activeProfile: "", profiles: {} });
}

export function saveConfig(config: Config) {
  writeJson(CONFIG_FILE, config);
}

export function getActiveProfile(): { name: string; profile: Profile } | null {
  const config = getConfig();
  const name = resolveProfileName();
  if (!name || !config.profiles[name]) {
    return null;
  }
  return { name, profile: config.profiles[name] };
}

export function setActiveProfile(name: string) {
  const config = getConfig();
  if (!config.profiles[name]) {
    throw new Error(`Profile "${name}" not found`);
  }
  config.activeProfile = name;
  saveConfig(config);
}

export function addProfile(name: string, profile: Profile) {
  const config = getConfig();
  config.profiles[name] = profile;
  if (!config.activeProfile) {
    config.activeProfile = name;
  }
  saveConfig(config);
}

export function listProfiles(): { name: string; profile: Profile; active: boolean }[] {
  const config = getConfig();
  return Object.entries(config.profiles).map(([name, profile]) => ({
    name,
    profile,
    active: name === config.activeProfile,
  }));
}

// Token operations
export function getToken(profileName?: string): TokenData | null {
  const tokens = readJson<Tokens>(TOKENS_FILE, {});
  const name = resolveProfileName(profileName);
  return tokens[name] ?? null;
}

export function saveToken(profileName: string, token: TokenData) {
  const tokens = readJson<Tokens>(TOKENS_FILE, {});
  tokens[profileName] = token;
  writeJson(TOKENS_FILE, tokens);
}

// State operations (checkout persistence)
interface State {
  [profileName: string]: { lastCheckoutId?: number };
}

export function getState(profileName?: string): { lastCheckoutId?: number } {
  const state = readJson<State>(STATE_FILE, {});
  const name = resolveProfileName(profileName);
  return state[name] ?? {};
}

export function saveCheckoutId(checkoutId: number, profileName?: string) {
  const state = readJson<State>(STATE_FILE, {});
  const name = resolveProfileName(profileName);
  state[name] = { ...state[name], lastCheckoutId: checkoutId };
  writeJson(STATE_FILE, state);
}

export function clearCheckoutId(profileName?: string) {
  const state = readJson<State>(STATE_FILE, {});
  const name = resolveProfileName(profileName);
  if (state[name]) {
    delete state[name].lastCheckoutId;
    writeJson(STATE_FILE, state);
  }
}
