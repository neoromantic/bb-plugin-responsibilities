"""Case context for messages from a shared Gmail account. No per-case polling."""

import json
from email.utils import getaddresses
from pathlib import Path


def rules_for(account, cases):
    return json.loads(Path(cases).read_text())[account] if cases else []


def search_filter(rules):
    if not rules:
        return "-in:sent -in:drafts -in:spam -in:trash"
    return "-in:drafts" if any(r["sent"] for r in rules) else "-in:sent -in:drafts"


def address_matches(address, contact):
    if "@" in contact:
        return address == contact
    domain = address.rpartition("@")[2]
    return domain == contact or domain.endswith("." + contact)


def describe(message, rules):
    if not rules:
        return ""
    labels = set(message["labels"])
    sent = "SENT" in labels
    if "DRAFT" in labels:
        return None
    exceptional = labels.intersection({"SENT", "SPAM", "TRASH"})
    thread = message["threadId"]
    sender = message.get("from") or ""
    senders = [addr.lower() for _, addr in getaddresses([sender])]
    recipients = [message.get(key) or "" for key in ("to", "cc", "bcc")]
    addresses = senders + [addr.lower() for _, addr in getaddresses(recipients)]
    subject = (message.get("subject") or "").casefold()
    content = subject + "\n" + (message.get("body") or "").casefold()
    bounce = any(term in sender.casefold() for term in ("postmaster", "mailer-daemon")) or any(
        term in subject for term in ("delivery status notification", "delivery failure", "undeliverable", "mail delivery failed")
    )
    contexts = []
    for rule in rules:
        if sent and not rule["sent"]:
            continue
        if thread in rule["threads"]:
            reason = "известная ветка"
        elif "TRASH" in labels and not rule["new_trash"]:
            continue
        elif any(
            address_matches(address, contact)
            for address in (addresses if rule["sent"] else senders)
            for contact in rule["contacts"]
        ):
            reason = "контакт проекта"
        elif any(term in content for term in rule["terms"]):
            reason = "упоминание проекта"
        elif bounce and any(contact in content for contact in rule["contacts"] if "@" in contact):
            reason = "возврат письма контакту"
        else:
            continue
        contexts.append(f"{rule['case']} ({reason})")
    if exceptional and not contexts:
        return None
    if contexts:
        direction = "исходящее" if sent else "входящее"
        folder = ", ".join(sorted(labels & {"SPAM", "TRASH"}))
        if folder:
            direction += f" ({folder})"
        return f"Gmail · {direction} · {', '.join(contexts)} · thread {thread}"
    return ""
