'use strict';
require('./browser-one-page.cjs').run('mobile').catch(error=>{console.error(error);process.exitCode=1;});
