import { Component } from '@angular/core';

import { UsageDashboard } from './usage/usage-dashboard';

@Component({
  selector: 'app-root',
  imports: [UsageDashboard],
  template: '<app-usage-dashboard />',
})
export class App {}
