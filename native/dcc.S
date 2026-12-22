# DCC.COM — real-mode DOS FOSSIL bridge. Assemble with GNU as --32 and
# link as flat binary at PSP:0100h. Run in the node's private drop folder.
# DCC.REQ = four-byte call stamp, uint16 sequence, COM port, 0..64 input bytes.
# DCC.RSP = matching stamp and sequence, last flag, 0..4096 terminal bytes.
.intel_syntax noprefix
.code16
.arch i8086
.section .text
.global _start
_start:
    cld
    mov si,0x81
    xor cx,cx
    mov cl,byte ptr [0x80]
args:
    jcxz usage
    lodsb
    dec cx
    cmp al,32
    je args
    sub al,48
    cmp al,1
    jb usage
    cmp al,9
    ja usage
    mov byte ptr [port],al
    dec al
    xor ah,ah
    mov word ptr [device],ax
    mov dx,ax
    xor bx,bx
    mov ah,4
    int 0x14
    cmp ax,0x1954
    jne usage
    jmp begin
usage:
    mov dx,offset help
    mov ah,9
    int 0x21
    mov ax,0x4c01
    int 0x21
begin:
    mov ah,0x2c
    int 0x21
    mov word ptr [request],cx
    mov word ptr [request+2],dx
    mov dx,offset req
    call remove
    mov dx,offset rsp
    call remove
    mov dx,offset tmp
    call remove
    mov cx,7
publish:
    push cx
    mov dx,offset tmp
    xor cx,cx
    mov ah,0x5b
    int 0x21
    pop cx
    jc fail
    mov bx,ax
    mov dx,offset request
    mov ah,0x40
    int 0x21
    jc file_error
    cmp ax,cx
    jne file_error
    mov ah,0x3e
    int 0x21
    jc fail
    push ds
    pop es
    mov dx,offset tmp
    mov di,offset req
    mov ah,0x56
    int 0x21
    jc fail
    cmp byte ptr [port],0
    je fail
    call timer
poll:
    call idle
    mov dx,offset rsp
    mov ax,0x3d00
    int 0x21
    jc poll
    mov bx,ax
    mov dx,offset response
    mov cx,4104
    mov ah,0x3f
    int 0x21
    jc file_error
    mov word ptr [count],ax
    mov ah,0x3e
    int 0x21
    mov dx,offset rsp
    call remove
    mov ax,word ptr [count]
    cmp ax,7
    jb fail
    cmp ax,4103
    ja fail
    sub word ptr [count],7
    push ds
    pop es
    mov si,offset response
    mov di,offset request
    mov cx,6
    cld
    repe cmpsb
    jne poll
    mov word ptr [next],offset response+7
    call timer
send:
    mov cx,word ptr [count]
    jcxz sent
    call carrier
    push ds
    pop es
    mov cx,word ptr [count]
    mov dx,word ptr [device]
    mov di,word ptr [next]
    mov ah,0x19
    int 0x14
    or ax,ax
    jz blocked
    cmp ax,word ptr [count]
    ja fail
    add word ptr [next],ax
    sub word ptr [count],ax
    jmp send
blocked:
    call idle
    jmp send
sent:
    cmp byte ptr [response+6],0
    jne success
    inc word ptr [seq]
    jnz receive
    inc word ptr [seq]
receive:
    call carrier
    push ds
    pop es
    mov dx,word ptr [device]
    mov di,offset request+7
    mov cx,64
    mov ah,0x18
    int 0x14
    cmp ax,64
    ja fail
    mov cx,ax
    add cx,7
    jmp publish
timer:
    xor ah,ah
    int 0x1a
    mov word ptr [started],dx
    ret
idle:
    int 0x28
    mov ax,0x1680
    int 0x2f
    xor ah,ah
    int 0x1a
    sub dx,word ptr [started]
    cmp dx,145
    jae fail
carrier:
    mov dx,word ptr [device]
    mov ah,3
    int 0x14
    test al,0x80
    jz dropped
    ret
dropped:
    mov byte ptr [port],0
    mov dx,offset req
    call remove
    mov cx,7
    jmp publish
remove:
    mov ah,0x41
    int 0x21
    ret
file_error:
    mov ah,0x3e
    int 0x21
fail:
    mov dx,offset tmp
    call remove
    mov ax,0x4c01
    int 0x21
success:
    # Return without changing DTR, line speed or the board's FOSSIL driver.
    mov ax,0x4c00
    int 0x21

help: .ascii "DCC 1  (COM1 through COM9, FOSSIL required)\r\n$"
req: .asciz "DCC.REQ"
rsp: .asciz "DCC.RSP"
tmp: .asciz "DCC.TMP"
device: .word 0
started: .word 0
count: .word 0
next: .word 0
request: .long 0
seq: .word 0
port: .byte 0
.space 64
response:
# DOS supplies remaining free memory after a COM image, including this 4104-byte buffer.
