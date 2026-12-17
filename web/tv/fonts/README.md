# 同梱の Web フォント

TV 画面で使うフォント(設計書 2.2・2.3・8.2)。外部から読み込まず、このサーバから配信する(SEC-07 の CSP `default-src 'self'` と、LAN 内での表示のため)。

| ファイル | フォント | 用途 | ライセンス |
| --- | --- | --- | --- |
| ZenKakuGothicNew-Regular.woff2 | Zen Kaku Gothic New 400 | 日本語 | SIL OFL 1.1(ZenKakuGothicNew-OFL.txt) |
| ZenKakuGothicNew-Medium.woff2 | Zen Kaku Gothic New 500 | 日本語 | 同上 |
| ZenKakuGothicNew-Bold.woff2 | Zen Kaku Gothic New 700 | 日本語 | 同上 |

## 作り方

元データは Google Fonts の公開リポジトリ(https://github.com/google/fonts)の `ofl/zenkakugothicnew/ZenKakuGothicNew-*.ttf`。
ファイルを小さくするため、fonttools の pyftsubset で文字を絞り、woff2 に変換した。

- 日本語:Shift_JIS で表せる文字(JIS 第1・第2水準の漢字、かな、英数字、記号)と `°℃·・…—–‐～` の 7,044 文字

```sh
# 日本語(Regular・Medium・Bold それぞれ)
uvx --from "fonttools[woff]" pyftsubset ZenKakuGothicNew-Regular.ttf \
  --text-file=jis.txt --flavor=woff2 --layout-features='*' \
  --output-file=ZenKakuGothicNew-Regular.woff2
```

`jis.txt` は、U+0020〜U+FFFF のうち Python の `"文字".encode("shift_jis")` が成功する文字を並べたもの。

JIS 第2水準に入っていない漢字(人名の異体字など)は、端末のフォントで表示される。
