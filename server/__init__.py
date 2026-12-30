"""Private Messenger server."""
import sys

try:
    import uvicorn  # noqa: F401
    import cryptography  # noqa: F401
    import fastapi  # noqa: F401
except ImportError as exc:  # pragma: no cover
    sys.exit(f"Missing dependency ({exc.name}). Run: pip install fastapi 'uvicorn[standard]' cryptography")

try:
    import websockets  # noqa: F401
except ImportError:
    try:
        import wsproto  # noqa: F401
    except ImportError:
        sys.exit("No WebSocket library installed. Run: pip install websockets")
