# Compact-Messenger-2

| Folder | Contents |
|---|---|
| `server/` | Python server |
| `web/` | Web client |
| `protocol/` | Message schemas and protocol notes |
| `clients/` | Native shells (not started) |
| `tests/` | Server and protocol tests |

The server needs `server/` and `web/` side by side.

```
pip install -r requirements.txt
python3 messenger.py -p 8443        # or: python3 -m server -p 8443

pip install -r requirements-dev.txt
pytest
```
