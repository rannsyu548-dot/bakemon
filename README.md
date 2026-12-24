# ばけっともんすたー 導入ガイド

## 1. 使うアプリ(すべて無料で始められます)
| アプリ | 役割 |
|---|---|
| Node.js(LTS版) https://nodejs.org | サーバーを動かす |
| Visual Studio Code https://code.visualstudio.com | コードを編集する |
| Chrome などのブラウザ | 遊ぶ |
| GitHub と Render(公開するときだけ) | インターネットに公開する |

## 2. フォルダ構成
    bakemon/
    ├─ package.json
    ├─ server.js      対戦のルール・通信
    ├─ data.js        ばけもん・技・タイプ相性
    └─ public/
       ├─ index.html  画面
       └─ img/        自分の絵を入れる(任意・自分で作る)

## 3. 自分のパソコンで動かす
1. Node.js と VS Code をインストールする
2. zip を展開し、VS Code の「ファイル → フォルダーを開く」で bakemon を開く
3. 「ターミナル → 新しいターミナル」で次を順に実行する

       npm install
       npm start

4. ブラウザで http://localhost:3000 を開く
5. 1人で試すときはタブを2つ開き、同じ合言葉を入れて対戦する

終了するときはターミナルで Ctrl + C を押します。

## 4. 同じWi-Fiの友達と遊ぶ
自分のPCのIPアドレスを調べ(Windowsは `ipconfig`、Macはシステム設定のネットワーク)、
友達に `http://そのIPアドレス:3000` を開いてもらいます。
ファイアウォールの確認が出たら許可してください(公共のWi-Fiでは使わないでください)。

## 5. 離れた友達と遊ぶ(公開)
1. GitHub でリポジトリを作り、bakemon の中身をアップロードする(node_modules は不要)
2. Render で「New → Web Service」を選び、そのリポジトリを接続する
3. Build Command は `npm install`、Start Command は `npm start`
4. 発行されたURLを友達に送る

無料プランは、しばらく使わないと停止して次の表示が遅くなることがあります。条件は公式サイトで確認してください。

## 6. 自分好みにする
- 絵: `public/img/hidama.png` のように「ID.png」で保存すると、絵文字の代わりに表示されます。
  ID は hidama, shizuku, happa, biri, goron, hayate, manpuku, chochin, kappa です。
- ばけもん追加: `data.js` の MONSTERS に1行足します(技は4つ)。
- 編集したら Ctrl + C → npm start で再起動し、ブラウザを再読み込みします。

## 7. ルール
- 6体対6体。相手を全滅させたら勝ち
- 1ターンに「技」か「交代」を選ぶ。交代が先、次に優先度、すばやさの順
- タイプ相性、タイプ一致(1.5倍)、急所、命中、PP
- 状態異常は やけど・まひ・どく
- 能力は レベル50相当

## 今回入れていないもの
特性、持ち物、性格、努力値、天候、複合タイプ、技を1つずつ演出するアニメ、切断後の再接続。

## 8. 自分だけのキャラを作る(制作室)
1. bakemon フォルダーに `admin-key.txt` を作り、8文字以上のパスワードを1行書く
2. `npm start` で起動し、http://localhost:3000/admin.html を開く
3. 技 → 特性・持ち物 → キャラ の順に作る
4. ゲーム画面を再読み込みすると反映される

- パスワードは自分だけが知っていれば、他の人は保存も削除もできません。
- 作ったデータは `custom.json` に保存されます。消さないようにバックアップしてください。
- 公開する場合は、パスワードを Render の環境変数 `ADMIN_KEY` に設定し、`admin-key.txt` は GitHub にアップロードしないでください。
- Render 上で作ったデータは再起動などで消えることがあります。自分のPCで作り、`custom.json` を GitHub にアップロードするのが安全です。
