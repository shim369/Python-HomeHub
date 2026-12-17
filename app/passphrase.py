"""持ち主の合言葉のハッシュ(設計書 5.6・SEC-18)。

ハッシュの作り方(出てきた1行を、公開先の環境変数 OWNER_PASSPHRASE_HASH に入れる):
    uv run python -m app.passphrase

合言葉そのものは、ファイル・DB・ログのどこにも残さない。
"""

import base64
import getpass
import hashlib
import secrets
import sys

MIN_LENGTH = 16
_N, _R, _P = 2**15, 8, 1
_MAXMEM = 64 * 1024 * 1024


def _scrypt(passphrase: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    """scrypt のハッシュ値を計算する。"""
    return hashlib.scrypt(passphrase.encode(), salt=salt, n=n, r=r, p=p, maxmem=_MAXMEM)


def hash_passphrase(passphrase: str) -> str:
    """合言葉をハッシュにする。形は「scrypt:n:r:p:ソルト:ハッシュ」。"""
    if len(passphrase) < MIN_LENGTH:
        raise ValueError(f"合言葉は{MIN_LENGTH}文字以上にしてください")
    salt = secrets.token_bytes(16)
    digest = _scrypt(passphrase, salt, _N, _R, _P)
    encoded = [base64.urlsafe_b64encode(b).decode() for b in (salt, digest)]
    return ":".join(["scrypt", str(_N), str(_R), str(_P), *encoded])


def verify_passphrase(passphrase: str, hashed: str) -> bool:
    """合言葉がハッシュと合うか。ハッシュの形が違うときは ValueError。"""
    name, n, r, p, salt, digest = hashed.split(":")
    if name != "scrypt":
        raise ValueError("unknown passphrase hash")
    actual = _scrypt(passphrase, base64.urlsafe_b64decode(salt), int(n), int(r), int(p))
    return secrets.compare_digest(actual, base64.urlsafe_b64decode(digest))


def main() -> int:
    """合言葉を2回たずね(画面には出さない)、ハッシュを表示する。"""
    first = getpass.getpass(f"合言葉({MIN_LENGTH}文字以上): ")
    if first != getpass.getpass("もう一度: "):
        print("2回の入力が違います", file=sys.stderr)
        return 1
    try:
        print(hash_passphrase(first))
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
