import os
import re

TARGET_DIRS = ['components', 'app', 'lib']
EXTENSIONS = ('.ts', '.tsx', '.js', '.jsx', '.json', '.md')

EXCLUDE_FILES = {'0001_initial.sql', '0020_scholar_pro_and_devops.sql', 'firebase-blueprint.json', 'firestore.rules'}

REPLACEMENTS = [
    ('MaukaLoop', 'EligibleIQ'),
    ('Mauka Loop', 'EligibleIQ'),
    ('Mauka Alerts', 'EligibleIQ Alerts'),
    ('Mauka', 'EligibleIQ'),
    ('maukaloop.in', 'eligibleiq.in'),
    ('maukaloop.com', 'eligibleiq.com'),
    ('maukaloop.app', 'eligibleiq.app'),
    ('joinmaukaloop.com', 'joineligibleiq.com'),
    ('maukaloop.co', 'eligibleiq.co.in'),
    ('@maukaloop', '@eligibleiq'),
]

modified_files = []

for root_dir in TARGET_DIRS:
    for root, dirs, files in os.walk(root_dir):
        for file in files:
            if file in EXCLUDE_FILES or not file.endswith(EXTENSIONS):
                continue
            filepath = os.path.join(root, file)
            try:
                with open(filepath, 'r', encoding='utf-8') as f:
                    content = f.read()

                new_content = content
                for old_str, new_str in REPLACEMENTS:
                    new_content = new_content.replace(old_str, new_str)

                if new_content != content:
                    with open(filepath, 'w', encoding='utf-8') as f:
                        f.write(new_content)
                    modified_files.append(filepath)
            except Exception as e:
                print(f"Error processing {filepath}: {e}")

print(f"Successfully rebranded {len(modified_files)} files across {TARGET_DIRS}.")
