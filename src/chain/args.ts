import { type AbiFunction, type AbiParameter, type Address, getAddress, isAddress, isHex, parseAbiItem, size } from "viem";

/** Capital letters in an address are a checksum, so most typos show. */
export function readAddress(text: string): { address?: Address; problem?: string } {
  const value = text.trim();
  if (!value) return {};
  if (!isAddress(value, { strict: false })) return { problem: "An address is 0x and 40 more characters." };
  if (!isAddress(value)) return { problem: "There is a typo in this address: its capital letters don't fit." };
  return { address: getAddress(value) };
}

/** Turns what somebody typed into the value a contract expects, or throws a sentence they can act on. */
export function parseArg(param: AbiParameter, text: string): unknown {
  const value = text.trim();
  if (param.type.endsWith("]") || param.type.startsWith("tuple")) {
    let parsed: unknown;
    try {
      // whole numbers too large for JSON are kept as text
      parsed = JSON.parse(value.replace(/(?<=[[,:\s])(-?\d{16,})(?=[\],}\s])/g, '"$1"'));
    } catch {
      throw new Error(`Write ${label(param)} as JSON, for example ${example(param)}`);
    }
    return nested(param, parsed);
  }
  if (param.type === "string") return text;
  if (param.type === "bool") {
    if (/^(true|yes|1)$/i.test(value)) return true;
    if (/^(false|no|0)$/i.test(value)) return false;
    throw new Error(`${label(param)} is true or false`);
  }
  if (param.type === "address") {
    const { address, problem } = readAddress(value);
    if (!address) throw new Error(problem ?? `${label(param)} is empty`);
    return address;
  }
  if (/^u?int/.test(param.type)) {
    if (!/^-?(\d+|0x[0-9a-f]+)$/i.test(value)) throw new Error(`${label(param)} is a whole number`);
    const number = BigInt(value);
    const bits = BigInt(param.type.replace(/\D/g, "") || 256);
    const [low, high] = param.type.startsWith("u")
      ? [0n, 2n ** bits - 1n]
      : [-(2n ** (bits - 1n)), 2n ** (bits - 1n) - 1n];
    if (number < low || number > high) throw new Error(`${label(param)} does not fit in ${param.type}`);
    return number;
  }
  if (param.type.startsWith("bytes")) {
    const length = Number(param.type.slice(5) || 0);
    if (!isHex(value) || value.length % 2) throw new Error(`${label(param)} starts with 0x and holds whole bytes`);
    if (length && size(value) !== length) throw new Error(`${label(param)} needs exactly ${length} bytes`);
    return value;
  }
  throw new Error(`This page can't fill in ${param.type}`);
}

function nested(param: AbiParameter, value: unknown): unknown {
  const list = param.type.match(/^(.*)\[(\d*)\]$/);
  if (list) {
    if (!Array.isArray(value)) throw new Error(`${label(param)} is a list`);
    if (list[2] && value.length !== Number(list[2])) throw new Error(`${label(param)} needs ${list[2]} items`);
    return value.map((item) => nested({ ...param, type: list[1]! } as AbiParameter, item));
  }
  if (param.type === "tuple") {
    const parts = (param as AbiParameter & { components: readonly AbiParameter[] }).components;
    const from = (part: AbiParameter, i: number) =>
      Array.isArray(value) ? value[i] : (value as Record<string, unknown> | null)?.[part.name ?? ""];
    return Object.fromEntries(parts.map((part, i) => [part.name ?? String(i), nested(part, from(part, i))]));
  }
  return parseArg(param, String(value));
}

export const label = (param: AbiParameter) => param.name?.replace(/^_+|_+$/g, "") || param.type;

export const example = (param: AbiParameter): string => {
  if (param.type.endsWith("]")) return param.type.startsWith("address") ? '["0x…", "0x…"]' : "[1, 2]";
  if (param.type.startsWith("tuple")) return "{ … }";
  if (param.type === "address") return "0x…";
  if (param.type === "bool") return "true or false";
  if (param.type === "string") return "text";
  if (param.type.startsWith("bytes")) return "0x…";
  return "0";
};

/** Reads a function the way a source file writes it, for contracts whose source nobody published. */
export function parseFunction(text: string): AbiFunction | undefined {
  try {
    const item = parseAbiItem(`function ${text.trim().replace(/^function\s+/, "").replace(/;$/, "")}`);
    return item.type === "function" ? item : undefined;
  } catch {
    return undefined;
  }
}

export const signature = (f: AbiFunction) => `${f.name}(${f.inputs.map((i) => i.type).join(",")})`;
