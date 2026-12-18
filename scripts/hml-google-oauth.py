#!/usr/bin/env python3
"""Configura e valida o Google OAuth da HOMOLOGAÇÃO sem expor credenciais (Missão 08.2.1 da Igreja ADVE; reutilizado na homologação de Avaliações).

O client_id é um identificador público (aparece na URL de autorização) e vem de GOOGLE_CLIENT_ID_HML, fixado
no workflow com o valor validado pelo Product Owner. O client secret é escolhido entre os secrets do GitHub
cujo nome contém GOOGLE e SECRET: vale o primeiro que o endpoint de token do Google aceita para esse client_id
(um código falso devolve invalid_grant quando o par está certo e invalid_client quando não está).

  configure  -> imprime em stdout o JSON para `wrangler secret bulk`; o relatório vai para stderr.
  check URL  -> valida a URL de autorização que o Worker publicado gera.

Nunca imprime valores: só nomes de secrets e impressões sha256 (8 primeiros caracteres).
"""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

CID = re.sub(r"\s", "", os.environ.get("GOOGLE_CLIENT_ID_HML", ""))
PREFERRED = os.environ.get("PREFERRED_SECRET", "")
REDIRECT = os.environ.get("REDIRECT_URI", "")


def fp(v: str) -> str:
    return hashlib.sha256(v.encode()).hexdigest()[:8]


def log(msg: str) -> None:
    # Também como anotação do GitHub Actions, para ficar visível no resumo da verificação (nunca contém valores).
    print("::notice::" + msg.lstrip("#- ").strip(), file=sys.stderr)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(msg + "\n")


def token_probe(secret: str) -> str:
    body = urllib.parse.urlencode({
        "client_id": CID, "client_secret": secret, "code": "codigo-falso-de-validacao",
        "redirect_uri": REDIRECT, "grant_type": "authorization_code",
    }).encode()
    req = urllib.request.Request("https://oauth2.googleapis.com/token", data=body, method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return "ok-inesperado-%d" % r.status
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode() or "{}").get("error", "http-%d" % e.code)
        except ValueError:
            return "http-%d" % e.code


def configure() -> int:
    if not CID.endswith(".apps.googleusercontent.com"):
        log("- ERRO: GOOGLE_CLIENT_ID_HML ausente ou inválido no workflow.")
        return 1
    secrets = json.loads(os.environ.get("ALL_SECRETS", "{}") or "{}")
    # Alternativa a toJSON(secrets): cada secret candidato chega como variável GS_<NOME>.
    secrets.update({k[3:]: v for k, v in os.environ.items() if k.startswith("GS_")})
    google = {k: re.sub(r"\s", "", v or "") for k, v in secrets.items() if "GOOGLE" in k.upper()}
    log("### Google OAuth de homologação")
    log(f"- client_id fixado no workflow (validado pelo Product Owner): impressão {fp(CID)}")
    log(f"- redirect_uri de homologação: {REDIRECT}")
    for name in sorted(google):
        if "CLIENT_ID" in name.upper():
            val = google[name]
            log(f"- secret {name}: impressão {fp(val)}; igual ao client_id validado: {'sim' if val == CID else 'NÃO'}")
    candidates = sorted((k for k in google if "SECRET" in k.upper() and google[k]),
                        key=lambda k: (k != PREFERRED, k))
    chosen = None
    for name in candidates:
        result = token_probe(google[name])
        ok = result == "invalid_grant"
        log(f"- secret {name} com o client_id validado: Google respondeu {result} -> {'par válido' if ok else 'recusado'}")
        if ok and chosen is None:
            chosen = name
    if chosen is None:
        log("- ERRO: nenhum client secret do GitHub pertence ao client_id validado. Salve o secret desse cliente.")
        return 1
    log(f"- client secret escolhido: {chosen}")
    print(json.dumps({"GOOGLE_CLIENT_ID": CID, "GOOGLE_CLIENT_SECRET": google[chosen]}))
    return 0


def check(loc: str) -> int:
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(loc).query)
    sent = (q.get("client_id") or [""])[0]
    redir = (q.get("redirect_uri") or [""])[0]
    state = (q.get("state") or [""])[0]
    log("### URL de autorização gerada pelo Worker publicado")
    log(f"- host: {urllib.parse.urlsplit(loc).netloc}")
    log(f"- client_id enviado: {sent}")
    log(f"- igual ao client_id validado, caractere por caractere: {'sim' if sent == CID else 'NÃO'} ({len(sent)} × {len(CID)} caracteres)")
    if sent != CID:
        diff = next((i for i, (a, b) in enumerate(zip(sent, CID)) if a != b), min(len(sent), len(CID)))
        log(f"- primeira diferença na posição {diff}")
    log(f"- redirect_uri enviado: {redir} ({'confere' if redir == REDIRECT else 'DIVERGE'})")
    log(f"- state presente: {'sim' if len(state) >= 16 else 'NÃO'}; PKCE S256: {'sim' if q.get('code_challenge_method') == ['S256'] else 'NÃO'}")
    req = urllib.request.Request(loc, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        page = r.read().decode("utf-8", "replace")
        final = r.geturl()
    bad = [b for b in ("invalid_client", "OAuth client was not found", "redirect_uri_mismatch", "deleted_client")
           if b.lower() in page.lower() or b.lower() in final.lower()]
    log(f"- resposta do Google: {'recusou (' + ', '.join(bad) + ')' if bad else 'aceitou o cliente e o redirecionamento'}")
    ok = sent == CID and redir == REDIRECT and len(state) >= 16 and not bad
    return 0 if ok else 1


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "configure":
        sys.exit(configure())
    if len(sys.argv) >= 3 and sys.argv[1] == "check":
        sys.exit(check(sys.argv[2]))
    print("uso: hml-google-oauth.py configure | check URL", file=sys.stderr)
    sys.exit(2)
