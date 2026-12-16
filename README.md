# Ravifi

An occasional journal for physical progress: one body photo and a few measurements, whenever you feel like it.

Use it at **[ravifi.pujia.ar](https://ravifi.pujia.ar)**.

## Run it

Needs Node 22.

```sh
npm install
npm run build

export RAVIFI_PUBLIC_ORIGIN=http://localhost:8410
export RAVIFI_DATA_DIR=./data
export RAVIFI_SMTP_URL=sink:./data/mail
export RAVIFI_MAIL_FROM=ravifi@localhost
export RAVIFI_SUPPORT_EMAIL=ravifi@localhost
npm start
```

Then open `http://localhost:8410`. Emails are saved in `data/mail` instead of being sent. All settings are in [`server/src/config.ts`](server/src/config.ts).

## License

[MIT](LICENSE)
