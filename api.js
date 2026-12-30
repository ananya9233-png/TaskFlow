const API = "/api";
async function request(path, method = "GET", body) {
  const token = localStorage.getItem("token");
  const r = await fetch(API + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (r.status === 401) {
    localStorage.removeItem("token");
    location.replace("index.html");
    throw Error("Please sign in again.");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Error(
      data.message || "Request failed. Check that TaskFlow is running.",
    );
  return data;
}
