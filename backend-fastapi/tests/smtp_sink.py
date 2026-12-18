"""A local SMTP server that only keeps what it is sent, for the servers under test."""

import email
import socketserver
import threading
import time
from email import policy


class _Handler(socketserver.StreamRequestHandler):
    def handle(self):
        def reply(line):
            self.wfile.write(f"{line}\r\n".encode())

        reply("220 sink")
        recipients = []
        while line := self.rfile.readline().decode("utf-8", "replace"):
            command = line[:4].upper()
            if command == "RCPT":
                recipients.append(line.split("<", 1)[1].split(">", 1)[0])
                reply("250 ok")
            elif command == "DATA":
                reply("354 go")
                body = []
                while (chunk := self.rfile.readline()) not in (b".\r\n", b""):
                    body.append(chunk[1:] if chunk.startswith(b"..") else chunk)
                message = email.message_from_bytes(b"".join(body), policy=policy.default)
                for recipient in recipients:
                    self.server.messages.append((recipient, message))
                recipients = []
                reply("250 ok")
            elif command == "QUIT":
                reply("221 bye")
                return
            else:
                reply("250 sink")


class Sink(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, port: int):
        super().__init__(("127.0.0.1", port), _Handler)
        self.messages = []
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def wait_for(self, recipient: str, count: int, seconds: float = 8) -> list:
        """Every message to `recipient`, once there are `count` of them."""
        deadline = time.time() + seconds
        while True:
            found = [m for to, m in self.messages if to == recipient]
            if len(found) >= count or time.time() > deadline:
                return found
            time.sleep(0.05)
