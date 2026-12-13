"""One-time setup for the local AI pass (VietOCR). Run from the project root:

    python ocr/setup_ai.py

Installs CPU PyTorch + VietOCR into the current Python and downloads the
weights to ocr/models/vietocr/. After this the OCR worker runs fully offline.
"""
import hashlib, subprocess, sys, urllib.request
from pathlib import Path

MODELS = {
    "vgg_seq2seq": ("https://vocr.vn/data/vietocr/vgg_seq2seq.pth", "0921503a41375a0584268e23ef3d414ea478a8fe8777865c7745d38f2d0bc5db"),
}
TARGET = Path(__file__).resolve().parent / "models" / "vietocr"


def pip(*args):
    subprocess.check_call([sys.executable, "-m", "pip", "install", *args])


def main():
    try:
        import torch  # noqa: F401
    except ImportError:
        pip("torch", "torchvision", "--index-url", "https://download.pytorch.org/whl/cpu")
    try:
        import vietocr  # noqa: F401
    except ImportError:
        # vietocr pins old versions of Pillow/albumentations that only training needs.
        pip("--no-deps", "vietocr==0.3.13")
        pip("einops", "gdown", "prefetch_generator", "pyyaml")
    TARGET.mkdir(parents=True, exist_ok=True)
    for name, (url, sha) in MODELS.items():
        path = TARGET / f"{name}.pth"
        if not path.exists():
            print("Downloading", url)
            urllib.request.urlretrieve(url, path)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != sha:
            path.unlink()
            sys.exit(f"Checksum mismatch for {name}; file removed. Try again.")
        print("OK", path)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import ai_reader
    print("AI pass:", ai_reader.status())


if __name__ == "__main__":
    main()
