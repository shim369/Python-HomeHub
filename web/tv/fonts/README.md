# 同梱の Web フォント

TV 画面で使うフォント(設計書 2.2・2.3・8.2)。外部から読み込まず、このサーバから配信する(SEC-07 の CSP `default-src 'self'` と、LAN 内での表示のため)。

| ファイル | フォント | 用途 | ライセンス |
| --- | --- | --- | --- |
| Outfit-Variable.woff2 | Outfit(可変ウェイト 100〜900) | 数字・英字 | SIL OFL 1.1(Outfit-OFL.txt) |
| ZenKakuGothicNew-Regular.woff2 | Zen Kaku Gothic New 400 | 日本語 | SIL OFL 1.1(ZenKakuGothicNew-OFL.txt) |
| ZenKakuGothicNew-Medium.woff2 | Zen Kaku Gothic New 500 | 日本語 | 同上 |
| ZenKakuGothicNew-Bold.woff2 | Zen Kaku Gothic New 700 | 日本語 | 同上 |

## 作り方

元データは Google Fonts の公開リポジトリ(https://github.com/google/fonts)の `ofl/outfit/Outfit[wght].ttf` と `ofl/zenkakugothicnew/ZenKakuGothicNew-*.ttf`。
ファイルを小さくするため、fonttools の pyftsubset で文字を絞り、woff2 に変換した。

- 日本語:Shift_JIS で表せる文字(JIS 第1・第2水準の漢字、かな、英数字、記号)と `°℃·・…—–‐～` の 7,044 文字
- Outfit:英数字と記号(U+0020-007E、U+00A0-00FF、U+2013、U+2014、U+2026、U+2103)

```sh
# 日本語(Regular・Medium・Bold それぞれ)
uvx --from "fonttools[woff]" pyftsubset ZenKakuGothicNew-Regular.ttf \
  --text-file=jis.txt --flavor=woff2 --layout-features='*' \
  --output-file=ZenKakuGothicNew-Regular.woff2

# Outfit
uvx --from "fonttools[woff]" pyftsubset "Outfit[wght].ttf" \
  --unicodes="U+0020-007E,U+00A0-00FF,U+00B0,U+2013,U+2014,U+2026,U+2103" \
  --flavor=woff2 --layout-features='*' --output-file=Outfit-Variable.woff2
```

`jis.txt` は、U+0020〜U+FFFF のうち Python の `"文字".encode("shift_jis")` が成功する文字を並べたもの。

JIS 第2水準に入っていない漢字(人名の異体字など)は、端末のフォントで表示される。
