"""Check the saved parade scores from hand-recorded observations."""
from pathlib import Path
import csv, collections, re

def score(layout,slot):
    rows = layout.split('/')
    ducks = layout.replace('/', ' ').split()
    assert ducks and all(re.fullmatch('[YPO][<>?]',x) for x in ducks)
    yellow = [x[1] for x in ducks if x[0]=='Y']
    pink = [x[1] for x in ducks if x[0]=='P']
    return (
        len(ducks)==5 and len(rows)==1,
        len(yellow)==4 and len(pink)==1 and len(ducks)==5,
        len(rows)==1 and len(pink)==1 and len(ducks)>=slot and ducks[slot-1][0]=='P',
        pink==['<'],
        bool(yellow) and all(x=='>' for x in yellow),
    )

def observations():
    with Path(__file__).with_name('observations.tsv').open() as f:
        yield from csv.DictReader(f,delimiter='\t')

if __name__=='__main__':
    totals=collections.defaultdict(list)
    for row in observations():
        trial=row['trial']
        bits=score(row['formation'],int(row['slot']))
        mark=''.join('✓' if b else '–' for b in bits)
        print(f"{trial:12} {row['contender']}  {row['formation']:20}  {mark}  {sum(bits)}/5")
        totals[trial].append(sum(bits))
    print()
    for k,v in totals.items():
        assert len(v)==4
        print(f"{k:12} {v.count(5)}/4 exact, {sum(v)}/20 checks")
