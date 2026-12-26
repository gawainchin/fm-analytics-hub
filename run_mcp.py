"""Absolute-path entry point for stdio clients that cannot set a working directory."""
from fm31.mcp_server import server


if __name__ == "__main__":
    server.run(transport="stdio")
