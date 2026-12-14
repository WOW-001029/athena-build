#!/bin/sh
find /tmp/tvimg /tmp/tvpcache /tmp/tvprobe -type f -mtime +1 -delete 2>/dev/null
rm -rf /tmp/lz /tmp/lk /tmp/rst /tmp/mig 2>/dev/null
exit 0
