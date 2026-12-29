#!/usr/bin/env python3
"""Keeps `python3 messenger.py` working for existing services and scripts. The server is in server/, the web client in web/."""
from server.__main__ import main

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
