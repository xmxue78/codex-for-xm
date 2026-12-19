#!/usr/bin/env python3
"""Fetch a bounded, manually source-checked set of CC BY reference figures.

Uses Python's standard library and macOS sips; does not infer species or crop
individual panels. The JSON audit records original and displayed hashes.
"""
import argparse
import datetime
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile
import urllib.parse
import urllib.request


LICENSE = "https://creativecommons.org/licenses/by/4.0/"
SOURCE_2023 = "https://www.mdpi.com/2309-608X/9/8/814"
SOURCE_2026 = "https://www.mdpi.com/2309-608X/12/11/838"


def figure(species, number, year, panels):
    article = "jof-09-00814" if year == 2023 else "jof-12-00838"
    return {
        "scientificName": species,
        "sourceUrl": SOURCE_2023 if year == 2023 else SOURCE_2026,
        "doi": "10.3390/jof9080814" if year == 2023 else "10.3390/jof12110838",
        "originalUrl": f"https://mdpi-res.com/jof/{article}/article_deploy/html/images/{article}-g{number:03d}-550.jpg",
        "figure": f"Figure {number}",
        "panels": panels,
        "credit": "F. Zhou; Zhou et al. (2023)" if year == 2023 else "Song et al. (2026), original article authors",
        "license": "CC BY 4.0",
        "licenseUrl": LICENSE,
        "containsOtherSpecies": False,
        "trainingEligible": False,
    }


FIGURES = [
    figure("Austroboletus albus", 4, 2023, "a–c：同种不同标本子实体"),
    figure("Xanthoconium violaceipes", 7, 2023, "a–e：同种不同标本子实体"),
    figure("Xanthoconium violaceofuscum", 9, 2023, "a–c：同种不同标本子实体"),
    figure("Xerocomus rutilans", 11, 2023, "a–d：同种不同标本子实体"),
    figure("Xerocomus subsplendidus", 13, 2023, "a–f：同种不同标本子实体"),
    figure("Amanita subkitamagotake", 2, 2026, "A–B：子实体；C–F：显微结构"),
    figure("Entoloma nigrocentrostriatum", 4, 2026, "A–B：子实体；C–E：显微结构"),
    figure("Lactarius pallidobrunneus", 6, 2026, "A–B：子实体；C–E：显微结构"),
    figure("Lactarius parviluteus", 7, 2026, "A–B：子实体；C–H：显微结构"),
    {
        "scientificName": "Russula wuyishanensis",
        "sourceUrl": "https://mycokeys.pensoft.net/article/195117/",
        "doi": "10.3897/mycokeys.134.195117",
        "originalUrl": "https://binary.pensoft.net/fig/1691554",
        "figure": "Figure 4",
        "panels": "A–C：子实体；其余为显微结构；整图属同一物种",
        "credit": "Zhong, Zeng, Wang and Yan (2026), original article authors",
        "license": "CC BY 4.0",
        "licenseUrl": LICENSE,
        "containsOtherSpecies": False,
        "trainingEligible": False,
    },
]


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def dimensions(path):
    result = subprocess.run(["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", str(path)], check=True, capture_output=True, text=True)
    width = int(re.search(r"pixelWidth:\s*(\d+)", result.stdout).group(1))
    height = int(re.search(r"pixelHeight:\s*(\d+)", result.stdout).group(1))
    return width, height


def seed_figures(path):
    seed = json.loads(path.read_text(encoding="utf-8"))
    sources = {source["id"]: source for source in seed["sources"]}
    figures = []
    missing = []
    for species in seed["species"]:
        source = sources[species["sourceId"]]
        if not species.get("images"):
            missing.append(species["scientificName"])
        for entry in species.get("images", []):
            if entry.get("containsOtherSpecies") is not False:
                continue
            url = urllib.parse.urlsplit(entry["url"])
            if url.scheme != "https" or url.hostname not in {"mdpi-res.com", "binary.pensoft.net", "www.frontiersin.org", "cdn.ncbi.nlm.nih.gov"}:
                raise ValueError("reference image URL is outside the checked publisher hosts")
            if entry.get("licenseUrl") != LICENSE or entry.get("license") != "CC BY 4.0":
                raise ValueError("reference image lacks the checked CC BY 4.0 license")
            if not entry.get("panels") or not entry.get("credit"):
                raise ValueError("reference image lacks panel or credit information")
            figures.append({
                "scientificName": species["scientificName"],
                "sourceUrl": entry.get("sourcePage", source["url"]),
                "doi": source["doi"],
                "originalUrl": entry["url"],
                "figure": entry["figure"],
                "panels": entry["panels"],
                "credit": entry["credit"],
                "license": entry["license"],
                "licenseUrl": entry["licenseUrl"],
                "containsOtherSpecies": entry.get("containsOtherSpecies", True),
                "trainingEligible": False,
            })
    return figures, missing


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=pathlib.Path, default=pathlib.Path("public/reference-images"))
    parser.add_argument("--audit", type=pathlib.Path, required=True)
    parser.add_argument("--seeds", type=pathlib.Path)
    parser.add_argument("--max-total-bytes", type=int, default=4 * 1024 * 1024)
    parser.add_argument("--max-pixels", type=int, default=1000)
    parser.add_argument("--jpeg-quality", type=int, default=78)
    parser.add_argument("--refresh-smaller-resized", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    args.audit.parent.mkdir(parents=True, exist_ok=True)
    audit = json.loads(args.audit.read_text(encoding="utf-8")) if args.audit.exists() else {"retrievedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "assets": []}
    figures, missing = seed_figures(args.seeds) if args.seeds else (FIGURES, [])
    audit.update({"updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "scope": "Bounded explicitly licensed, source-checked whole figures; no panel cropping or model training", "settings": {"maxPixels": args.max_pixels, "jpegQuality": args.jpeg_quality, "maxTotalBytes": args.max_total_bytes}, "failures": [], "missingImageSpecies": missing})
    for item in figures:
        try:
            existing = next((row for row in audit["assets"] if row["originalUrl"] == item["originalUrl"] and row["scientificName"] == item["scientificName"]), None)
            if existing:
                path = args.output / pathlib.Path(existing["url"]).name
                smaller_resized = args.refresh_smaller_resized and not existing["transform"].startswith("none;") and max(existing["width"], existing["height"]) < args.max_pixels
                if path.exists() and not smaller_resized and sha256(path.read_bytes()) == existing["sha256"]:
                    existing.update(item)
                    print(f"Reused {item['scientificName']}", flush=True)
                    continue
            request = urllib.request.Request(item["originalUrl"], headers={"User-Agent": "WuyishanResearchReferenceLibrary/1.0"})
            with urllib.request.urlopen(request, timeout=45) as response:
                data = response.read(12 * 1024 * 1024 + 1)
                content_type = response.headers.get_content_type()
                resolved_url = response.url
            if len(data) > 12 * 1024 * 1024 or not content_type.startswith("image/"):
                raise ValueError("unexpected content type or figure exceeds 12 MiB")
            with tempfile.TemporaryDirectory(prefix="wuyi-reference-") as temporary:
                original = pathlib.Path(temporary) / "original"
                original.write_bytes(data)
                original_width, original_height = dimensions(original)
                processed = pathlib.Path(temporary) / "display.jpg"
                if content_type == "image/jpeg" and max(original_width, original_height) <= args.max_pixels:
                    processed.write_bytes(data)
                    transform = "none; original JPEG retained"
                else:
                    subprocess.run(["/usr/bin/sips", "-Z", str(args.max_pixels), "-s", "format", "jpeg", "-s", "formatOptions", str(args.jpeg_quality), str(original), "--out", str(processed)], check=True, capture_output=True)
                    transform = f"whole figure fitted within {args.max_pixels} px; JPEG quality {args.jpeg_quality}; no crop"
                width, height = dimensions(processed)
                displayed = processed.read_bytes()
            digest = sha256(displayed)
            if sum(row["size"] for row in audit["assets"]) - (existing["size"] if existing else 0) + len(displayed) > args.max_total_bytes:
                raise ValueError("reference figure total would exceed configured byte limit")
            name = digest[:24] + ".jpg"
            (args.output / name).write_bytes(displayed)
            record = {**item, "resolvedUrl": resolved_url, "originalSha256": sha256(data), "originalBytes": len(data), "originalWidth": original_width, "originalHeight": original_height, "sha256": digest, "size": len(displayed), "width": width, "height": height, "transform": transform, "url": "/reference-images/" + name, "accessedAt": audit["updatedAt"]}
            if existing:
                audit["assets"][audit["assets"].index(existing)] = record
                previous = args.output / pathlib.Path(existing["url"]).name
                if previous.name != name and previous.exists():
                    previous.unlink()
            else:
                audit["assets"].append(record)
            print(f"Saved {item['scientificName']}: {width}x{height}, {len(displayed)} bytes", flush=True)
        except Exception as error:
            audit["failures"].append({**item, "error": str(error)})
            print(f"Unavailable {item['scientificName']}: {error}", flush=True)
        args.audit.write_text(json.dumps(audit, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.audit.write_text(json.dumps(audit, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"saved": len(audit["assets"]), "failed": len(audit["failures"]), "bytes": sum(item["size"] for item in audit["assets"])}))


if __name__ == "__main__":
    main()
