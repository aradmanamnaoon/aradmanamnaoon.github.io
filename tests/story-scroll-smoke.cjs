'use strict';
require('./browser-one-page.cjs').run('scroll').catch(error=>{console.error(error);process.exitCode=1;});
