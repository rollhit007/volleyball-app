
# Checks for matching (), [], {}. Ignores strings and comments.

def check(file_path):
    with open(file_path, 'r', encoding='utf-8') as f:
        lines = f.readlines()
    
    stack = []
    in_string = False
    string_char = None
    in_comment_block = False

    for line_num, line in enumerate(lines, 1):
        for i, char in enumerate(line):
            # Comments
            if not in_string and not in_comment_block:
                if line[i:i+2] == '//':
                    break # Rest of line is comment
                if line[i:i+2] == '/*':
                    in_comment_block = True
                    continue # Skip current char
            
            if in_comment_block:
                if line[i:i+2] == '*/':
                    in_comment_block = False
                continue

            # Strings
            if not in_comment_block:
                if char in ('"', "'", '`'):
                    if not in_string:
                        in_string = True
                        string_char = char
                    elif string_char == char:
                        # naive backslash check
                        if i > 0 and line[i-1] == '\\' and (i < 2 or line[i-2] != '\\'):
                            pass # Escaped quote
                        else:
                            in_string = False
                            string_char = None
            
            if in_string:
                continue

            # Brackets
            if char in '({[':
                stack.append((char, line_num, i+1))
            elif char in ')}]':
                if not stack:
                    print(f"Unmatched closing '{char}' at line {line_num} col {i+1}")
                    return
                last_open, start_line, start_col = stack.pop()
                expected_close = {'(': ')', '{': '}', '[': ']'}[last_open]
                if char != expected_close:
                    print(f"Mismatched closing '{char}' at line {line_num} col {i+1}. Expected '{expected_close}' for '{last_open}' from line {start_line} col {start_col}")
                    return

    if stack:
        last_open, start_line, start_col = stack[-1]
        print(f"Unclosed '{last_open}' from line {start_line} col {start_col}")

check(r"c:\Users\sasir\volleyball-app\app\game\[gameId]\page.tsx")
