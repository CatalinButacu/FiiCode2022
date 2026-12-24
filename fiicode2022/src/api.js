export const PAUSED = "paused";

// A reply that is not from our API means that the free daily limit stopped the Worker.
export async function api(method, path, body, retried = false) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("No connection. Try again.");
  }
  // Nobody needs to sign up: the first change creates an anonymous guest.
  if (response.status === 401 && method !== "GET" && !retried) {
    await api("POST", "/guest", { as: "citizen" }, true);
    return api(method, path, body, true);
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data;
  const error = new Error(
    data?.error ?? "The service is paused. Try again after 00:00 UTC.",
  );
  error.name = !data || data.paused ? PAUSED : "Error";
  throw error;
}

// The slow hashing runs here: the free plan gives the server very little time.
export async function passwordKey(name, password) {
  const encode = (value) => new TextEncoder().encode(value);
  const material = await crypto.subtle.importKey(
    "raw",
    encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: encode(`town-square:${name.trim().toLowerCase()}`),
      iterations: 600000,
    },
    material,
    256,
  );
  return [...new Uint8Array(bits)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Makes a photo small in the browser. Drawing it again also drops its location data.
export async function uploadPhoto(postId, file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  let blob;
  for (const quality of [0.8, 0.6, 0.4, 0.25]) {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob.size <= 200000) break;
  }
  const response = await fetch(`/api/posts/${postId}/photos`, { method: "POST", body: blob });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "The photo was not saved.");
}
