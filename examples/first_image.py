"""Submit a single free mock job on the default local box-forge stack."""

import argparse
import json
import time
from getpass import getpass
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

API = "http://127.0.0.1:5173/api/v1"
MODEL = "mock/image"


class NoRedirect(HTTPRedirectHandler):
    """Keep the demo's authorization header on the loopback API."""

    def redirect_request(self, *args, **kwargs):
        return None


http = build_opener(ProxyHandler({}), NoRedirect())


def api(path, token="", payload=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    request = Request(API + path, data=data, headers=headers)  # noqa: S310 - fixed loopback API
    with http.open(request, timeout=15) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--token", action="store_true", help="prompt for a local personal token")
    args = parser.parse_args()
    if args.token:
        token = getpass("Local box-forge token: ").strip()
        if not token:
            raise SystemExit("A token is required with --token.")
    else:
        session = api(
            "/auth/dev-login",
            payload={"open_id": "ou_demo_artist", "name": "演示·美术", "email": "artist@box.local"},
        )
        token = session["access_token"]

    if MODEL not in {entry["model_id"] for entry in api("/models", token)}:
        raise SystemExit("Enable mock/image on the default local stack. No job submitted.")

    job = api(
        "/generations",
        token,
        {
            "kind": "text_to_image",
            "model_id": MODEL,
            "prompt": "A studio box with a floating lid",
            "params": {"n": 1},
        },
    )
    print("Generation", job["id"])
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        job = api("/generations/" + job["id"], token)
        if job["status"] == "succeeded":
            break
        if job["status"] not in {"queued", "running"}:
            raise SystemExit(f"Job {job['status']}. Check My Works for details.")
        time.sleep(1)
    else:
        raise SystemExit("Timed out. Check the worker and job status before resubmitting.")

    asset = job["output_asset_ids"][0]
    link = api(f"/assets/{asset}/download-url", token)["download_url"]
    url = urlsplit(link)
    if url.scheme != "http" or url.hostname not in {"localhost", "127.0.0.1"} or url.port != 9000:
        raise SystemExit("Expected the default local object store on port 9000.")
    # The storage URL is already signed. Never send the API token to object storage.
    with http.open(link, timeout=15) as response:
        data = response.read()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise SystemExit("The mock provider did not return a PNG.")
    output = Path(f"box-forge-{asset}.png")
    with output.open("xb") as f:
        f.write(data)
    print("Saved", output)


if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        raise SystemExit(
            f"HTTP {error.code}. Check the local stack, account and token permissions."
        ) from None
    except (URLError, TimeoutError):
        raise SystemExit("Cannot reach the local stack. Check the API and storage ports.") from None
