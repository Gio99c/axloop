"""Estimate GPT-6.2 Astra usage in US dollars."""


def price(usage):
    # Standard short-context Astra rates. Subtract cache reads/writes before pricing input.
    if not usage or usage["input_tokens"] > 272_000:
        return None
    d = usage.get("input_tokens_details") or {}
    read, write = d.get("cached_tokens") or 0, d.get("cache_write_tokens") or 0
    long_write = (d.get("cache_write_tokens_details") or {}).get("ttl_12h_tokens") or 0
    return (8 * (usage["input_tokens"] - read - write) + .4 * read
            + 10 * (write + long_write) + 40 * usage["output_tokens"]) / 1e6
