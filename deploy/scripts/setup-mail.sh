#!/usr/bin/env bash
# Provision the loopback MTA that Ravifi hands transactional mail to.
#
# .jri/specs/architecture/12-operations-and-deployment.md calls for "a local MTA (Postfix)
# [that] listens on loopback and relays outbound transactional mail for the configured sender
# domain, with SPF, DKIM and DMARC records published for it", and notes that "swapping the MTA
# or moving to a relay is a configuration change, not a code change".
#
# This host relays through iCloud rather than delivering to the internet directly, because
# pujia.ar's MX and SPF (`v=spf1 include:icloud.com ~all`) already designate Apple as the
# domain's sender, and the VPS's reverse DNS is vps-ee3e4d09.vps.ovh.ca — mail sent straight
# from this IP would fail SPF alignment and be spam-foldered. Relaying through Apple means
# outbound mail is SPF-aligned and DKIM-signed by the domain's real mail provider, with no DNS
# or PTR changes required. Postfix still owns the queue and retry behaviour; the application
# only ever knows RAVIFI_SMTP_URL=smtp://127.0.0.1:25.
#
# Requires ICLOUD_APP_PASSWORD in the environment (it lives in ~/.env on this host).
set -euo pipefail

RELAY_HOST="${RAVIFI_RELAY_HOST:-smtp.mail.me.com}"
RELAY_PORT="${RAVIFI_RELAY_PORT:-587}"
RELAY_USER="${RAVIFI_RELAY_USER:-nicolaspujia@icloud.com}"
MAIL_HOSTNAME="${RAVIFI_MAIL_HOSTNAME:-ravifi.pujia.ar}"

: "${ICLOUD_APP_PASSWORD:?set ICLOUD_APP_PASSWORD (see ~/.env) before running}"
RELAY_PASS="$(printf '%s' "$ICLOUD_APP_PASSWORD" | tr -d '[:space:]')"

if ! dpkg -s postfix >/dev/null 2>&1; then
  echo "installing postfix..."
  sudo debconf-set-selections <<< "postfix postfix/main_mailer_type select Internet Site"
  sudo debconf-set-selections <<< "postfix postfix/mailname string $MAIL_HOSTNAME"
  sudo DEBIAN_FRONTEND=noninteractive apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postfix libsasl2-modules
fi

echo "configuring postfix relay -> $RELAY_HOST:$RELAY_PORT"
sudo postconf -e "myhostname = $MAIL_HOSTNAME"
sudo postconf -e "myorigin = pujia.ar"
sudo postconf -e "mydestination = localhost"
sudo postconf -e "inet_interfaces = loopback-only"
sudo postconf -e "inet_protocols = ipv4"
sudo postconf -e "relayhost = [$RELAY_HOST]:$RELAY_PORT"
sudo postconf -e "smtp_sasl_auth_enable = yes"
sudo postconf -e "smtp_sasl_password_maps = hash:/etc/postfix/sasl_passwd"
sudo postconf -e "smtp_sasl_security_options = noanonymous"
sudo postconf -e "smtp_sasl_mechanism_filter = plain, login"
sudo postconf -e "smtp_tls_security_level = encrypt"
sudo postconf -e "smtp_tls_CAfile = /etc/ssl/certs/ca-certificates.crt"
sudo postconf -e "smtp_tls_wrappermode = no"
# Apple rejects a MAIL FROM that is not one of the account's addresses, so anything the
# application does not explicitly stamp is rewritten to the account's custom-domain address.
sudo postconf -e "sender_canonical_maps = regexp:/etc/postfix/sender_canonical"
sudo postconf -e "maximal_queue_lifetime = 1d"
sudo postconf -e "bounce_queue_lifetime = 1d"
sudo postconf -e "smtp_helo_name = $MAIL_HOSTNAME"

printf '[%s]:%s %s:%s\n' "$RELAY_HOST" "$RELAY_PORT" "$RELAY_USER" "$RELAY_PASS" \
  | sudo tee /etc/postfix/sasl_passwd >/dev/null
sudo chmod 600 /etc/postfix/sasl_passwd
sudo postmap /etc/postfix/sasl_passwd

# Local system senders (root@, nico@, cron) become the real mailbox; the application's own
# From: nicolas@pujia.ar is already valid and passes through untouched.
sudo tee /etc/postfix/sender_canonical >/dev/null <<'MAP'
/^nicolas@pujia\.ar$/            nicolas@pujia.ar
/^.*@ravifi\.pujia\.ar$/         nicolas@pujia.ar
/^root$|^root@/                  nicolas@pujia.ar
/^nico$|^nico@/                  nicolas@pujia.ar
MAP

# The smoke test registers throwaway accounts at @smoke.invalid. Those messages would be relayed,
# fail to resolve, and bounce back into the real mailbox as backscatter, so they are discarded at
# the MTA instead. `.invalid` is reserved by RFC 2606 and can never be a real destination.
sudo tee /etc/postfix/transport >/dev/null <<'MAP'
smoke.invalid    discard:
MAP
sudo postmap /etc/postfix/transport
sudo postconf -e "transport_maps = hash:/etc/postfix/transport"

sudo systemctl enable --now postfix
sudo systemctl restart postfix
sleep 1
sudo systemctl is-active postfix
echo "postfix ready on 127.0.0.1:25"
