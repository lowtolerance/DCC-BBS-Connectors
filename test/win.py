"""Act as a Windows BBS with a single loopback caller."""
import socket
import subprocess
import sys
from pathlib import Path


def expect(sock, message):
    while message:
        chunk = sock.recv(len(message))
        assert chunk and message.startswith(chunk)
        message = message[len(chunk):]


helper, node, drop = sys.argv[1:]
with socket.socket() as listener:
    listener.bind(('127.0.0.1', 0))
    listener.listen(1)
    with socket.create_connection(listener.getsockname(), timeout=6) as caller:
        board, _ = listener.accept()
        with board:
            board.set_inheritable(True)
            Path(drop).write_bytes(f'2\r\n{board.fileno()}\r\n'.encode('ascii'))
            child = subprocess.Popen([helper, node, 'synthetic', drop, '1'], close_fds=False)
            try:
                expect(caller, b'READY')
                caller.sendall(b'\xdb')
                expect(caller, b'ACK')
                assert child.wait(timeout=6) == 0
                board.sendall(b'RETURNED')
                expect(caller, b'RETURNED')
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait()
